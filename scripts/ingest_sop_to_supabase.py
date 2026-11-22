"""Nạp các điều khoản SOP vào cơ sở dữ liệu vector Supabase bằng embedding local."""

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

from sentence_transformers import SentenceTransformer
from supabase import Client, create_client


PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

from backend.app.core.config import settings  # noqa: E402


SOP_PATH = PROJECT_ROOT / "data" / "knowledge" / "sop_documents.json"
TABLE_NAME = "sop_vectors"
REQUIRED_CATEGORIES = {
    "van_chuyen",
    "bao_hanh",
    "doi_tra",
    "thanh_toan",
    "khieu_nai",
}
MIN_CHUNK_WORDS = 150
MAX_CHUNK_WORDS = 250
REQUIRED_FIELDS = {"id", "category", "title", "content", "keywords"}
_embedding_model: SentenceTransformer | None = None


def get_embedding_model() -> SentenceTransformer:
    """Tái sử dụng embedding model trong suốt tiến trình nạp dữ liệu."""
    global _embedding_model
    if _embedding_model is None:
        _embedding_model = SentenceTransformer(
            settings.EMBEDDING_MODEL,
            trust_remote_code=True,
        )
    return _embedding_model


def load_sop_documents(path: Path = SOP_PATH) -> list[dict[str, Any]]:
    """Đọc và xác thực danh sách SOP JSON trước khi tạo embedding."""
    if not path.is_file():
        raise FileNotFoundError(f"Không tìm thấy file SOP: {path}")

    documents = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(documents, list) or not documents:
        raise ValueError("File SOP phải chứa một mảng JSON không rỗng.")

    seen_ids: set[str] = set()
    for index, document in enumerate(documents, start=1):
        if not isinstance(document, dict) or not REQUIRED_FIELDS.issubset(document):
            raise ValueError(
                f"SOP ở vị trí {index} phải có đủ các trường: "
                f"{', '.join(sorted(REQUIRED_FIELDS))}."
            )
        if not all(
            isinstance(document[field], str) and document[field].strip()
            for field in ("id", "category", "title", "content")
        ):
            raise ValueError(
                f"SOP ở vị trí {index} có id/category/title/content không hợp lệ."
            )
        if document["id"] in seen_ids:
            raise ValueError(f"Mã SOP bị trùng: {document['id']}.")
        seen_ids.add(document["id"])
        if document["category"] not in REQUIRED_CATEGORIES:
            raise ValueError(
                f"Danh mục SOP không được hỗ trợ: {document['category']}."
            )
        if (
            not isinstance(document["keywords"], list)
            or not all(
                isinstance(keyword, str) and keyword.strip()
                for keyword in document["keywords"]
            )
        ):
            raise ValueError(
                f"Keywords của SOP {document['id']} phải là danh sách chuỗi."
            )
        word_count = len(document["content"].split())
        if not MIN_CHUNK_WORDS <= word_count <= MAX_CHUNK_WORDS:
            raise ValueError(
                f"SOP {document['id']} có {word_count} từ; "
                f"mỗi đoạn phải có từ {MIN_CHUNK_WORDS} đến "
                f"{MAX_CHUNK_WORDS} từ."
            )

    missing_categories = REQUIRED_CATEGORIES - {
        document["category"] for document in documents
    }
    if missing_categories:
        raise ValueError(
            "File SOP thiếu các danh mục bắt buộc: "
            f"{', '.join(sorted(missing_categories))}."
        )
    return documents


def _embed_text(text: str) -> list[float]:
    """Tạo và xác thực vector nhúng bằng cùng model với lúc truy vấn."""
    model = get_embedding_model()
    embedding = model.encode(
        f"search_document: {text}",
        normalize_embeddings=True,
    ).tolist()
    if len(embedding) != settings.EMBEDDING_DIMENSIONS:
        raise ValueError(
            "Embedding không đúng số chiều yêu cầu: "
            f"nhận {len(embedding)}, cần {settings.EMBEDDING_DIMENSIONS}."
        )
    if not all(
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
        for value in embedding
    ):
        raise ValueError("Embedding chứa giá trị không phải số hữu hạn.")
    return [float(value) for value in embedding]


def ingest_sop(rebuild: bool = False) -> int:
    """Đọc SOP, tạo vector và nạp các điều khoản vào bảng Supabase."""
    documents = load_sop_documents()
    print(f"Đã đọc và xác thực được {len(documents)} điều khoản SOP.")

    records: list[dict[str, Any]] = []
    for index, document in enumerate(documents, start=1):
        print(
            f"Đang tạo embedding {index}/{len(documents)} "
            f"cho {document['id']}..."
        )
        embedding_text = (
            f"{document['title']}\n{document['content']}\n"
            f"Keywords: {'; '.join(document['keywords'])}"
        )
        records.append(
            {
                "sop_code": document["id"],
                "category": document["category"],
                "title": document["title"],
                "content": document["content"],
                "metadata": {
                    "policy_id": document["id"],
                    "category": document["category"],
                    "title": document["title"],
                },
                "embedding": _embed_text(embedding_text),
            }
        )

    client: Client = create_client(
        settings.SUPABASE_URL,
        settings.SUPABASE_KEY,
    )
    table = client.table(TABLE_NAME)
    if rebuild:
        print("Đang xóa toàn bộ các bản ghi SOP cũ trong Supabase...")
        table.delete().neq("content", "").execute()

    print(f"Đang upsert {len(records)} điều khoản vào Supabase...")
    table.upsert(records, on_conflict="sop_code").execute()
    print(f"Hoàn tất upsert {len(records)} điều khoản SOP.")
    return len(records)


def main() -> None:
    """Đọc tham số dòng lệnh và chạy tiến trình nạp SOP."""
    parser = argparse.ArgumentParser(
        description="Nạp cẩm nang SOP vào Supabase Vector DB."
    )
    parser.add_argument(
        "--rebuild",
        action="store_true",
        help="Xóa các bản ghi SOP hiện có trước khi nạp lại.",
    )
    args = parser.parse_args()
    ingest_sop(rebuild=args.rebuild)


if __name__ == "__main__":
    main()
