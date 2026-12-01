"""Truy xuất SOP bằng Hybrid Search, RRF và metadata filtering của Supabase."""

import json
import math
import os
import urllib.error
import urllib.request
from typing import Any

try:
    from app.core.config import settings
    from app.services.supabase_client import supabase
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.core.config import settings
    from backend.app.services.supabase_client import supabase


RPC_NAME = "match_sop_hybrid"
MAX_SOP_RESULTS = 2
GEMINI_EMBEDDING_MODEL = "gemini-embedding-001"
SOP_CATEGORIES = {
    "van_chuyen",
    "bao_hanh",
    "doi_tra",
    "thanh_toan",
    "khieu_nai",
}
CATEGORY_MAP = {
    "shipping": "van_chuyen",
    "order_delivery": "van_chuyen",
    "product_quality": "bao_hanh",
    "product_defect": "bao_hanh",
    "return_refund": "doi_tra",
    "billing_invoice": "thanh_toan",
    "service_attitude": "khieu_nai",
}


def _call_gemini_embedding_api(text: str, task_type: str = "RETRIEVAL_QUERY") -> list[float]:
    """Gọi trực tiếp Google Gemini Embedding API miễn phí (768 chiều)."""
    api_key = getattr(settings, "GEMINI_API_KEY", None) or os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError(
            "Thiếu biến môi trường GEMINI_API_KEY để tạo embedding."
        )

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{GEMINI_EMBEDDING_MODEL}:embedContent?key={api_key}"
    )
    payload = json.dumps({
        "model": f"models/{GEMINI_EMBEDDING_MODEL}",
        "content": {"parts": [{"text": text}]},
        "taskType": task_type,
        "outputDimensionality": settings.EMBEDDING_DIMENSIONS,
    }).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Gemini Embedding API HTTP {exc.code}: {detail}") from exc

    values = data.get("embedding", {}).get("values")
    if not isinstance(values, list) or not values:
        raise ValueError(f"Phản hồi không hợp lệ từ Gemini Embedding API: {data}")
    return values


class AdvancedSOPRetriever:
    """Truy xuất SOP theo truy vấn gốc, phân loại và điểm RRF từ Supabase."""

    def retrieve_relevant_sop(
        self,
        raw_review: str,
        detected_categories: list[str] | str | None = None,
        top_k: int = MAX_SOP_RESULTS,
        *,
        query_embedding: list[float] | None = None,
    ) -> list[dict[str, Any]]:
        """Tìm các chính sách SOP gần nhất với phản hồi và trả về siêu dữ liệu."""
        if not raw_review or not raw_review.strip():
            raise ValueError("Nội dung phản hồi không được để trống.")
        if top_k < 1:
            raise ValueError("top_k phải lớn hơn hoặc bằng 1.")
        top_k = min(top_k, MAX_SOP_RESULTS)

        # Tạo embedding từ truy vấn gốc để giữ ngữ nghĩa; nhãn danh mục chỉ dùng như bộ lọc.
        query_text = raw_review.strip()
        if query_embedding is None:
            query_embedding = self._embed_query(query_text)

        if detected_categories is None:
            filter_categories = None
        else:
            categories = (
                [detected_categories]
                if isinstance(detected_categories, str)
                else detected_categories
            )
            if not isinstance(categories, list) or not all(
                isinstance(category, str) and category.strip()
                for category in categories
            ):
                raise ValueError(
                    "detected_categories phải là chuỗi hoặc danh sách chuỗi."
                )

            mapped_categories = []
            for category in categories:
                normalized_category = category.strip().lower()
                if normalized_category in CATEGORY_MAP:
                    mapped_category = CATEGORY_MAP[normalized_category]
                elif normalized_category in SOP_CATEGORIES:
                    mapped_category = normalized_category
                elif normalized_category in {
                    "general_inquiry",
                    "positive_feedback",
                    "policy_inquiry",
                }:
                    continue
                else:
                    raise ValueError(
                        f"Danh mục SOP không được hỗ trợ: {category}."
                    )
                if mapped_category not in mapped_categories:
                    mapped_categories.append(mapped_category)
            filter_categories = mapped_categories

        response = supabase.rpc(
            RPC_NAME,
            {
                "query_text": query_text,
                "query_embedding": query_embedding,
                "match_count": top_k,
                "filter_categories": filter_categories,
            },
        ).execute()

        if not isinstance(response.data, list):
            raise TypeError(
                "RPC match_sop_hybrid phải trả về danh sách kết quả."
            )

        results = []
        for row in response.data:
            if not isinstance(row, dict):
                raise TypeError("Mỗi kết quả match_sop_hybrid phải là một object.")
            required_fields = {
                "sop_code",
                "title",
                "content",
                "category",
                "rrf_score",
            }
            missing_fields = required_fields - row.keys()
            if missing_fields:
                raise ValueError(
                    "Kết quả match_sop_hybrid thiếu trường: "
                    f"{', '.join(sorted(missing_fields))}."
                )
            if not all(
                isinstance(row[field], str) and row[field].strip()
                for field in ("sop_code", "title", "content", "category")
            ):
                raise ValueError(
                    "Kết quả match_sop_hybrid chứa metadata SOP không hợp lệ."
                )
            score = row["rrf_score"]
            if (
                not isinstance(score, (int, float))
                or isinstance(score, bool)
                or not math.isfinite(score)
            ):
                raise ValueError("rrf_score phải là một số hữu hạn.")

            sop_code = row["sop_code"]
            results.append({
                "sop_code": sop_code,
                "policy_id": sop_code,
                "title": row["title"],
                "content": row["content"],
                "category": row["category"],
                "rrf_score": float(score),
            })
        return results[:top_k]

    @staticmethod
    def _embed_query(query_text: str) -> list[float]:
        """Tạo vector truy vấn qua Google Gemini Embedding API và chuẩn hóa L2."""
        embedding_list = _call_gemini_embedding_api(
            query_text,
            task_type="RETRIEVAL_QUERY",
        )

        if len(embedding_list) != settings.EMBEDDING_DIMENSIONS:
            raise ValueError(
                "Embedding không đúng số chiều yêu cầu: "
                f"nhận {len(embedding_list)}, cần {settings.EMBEDDING_DIMENSIONS}."
            )
        if not all(
            isinstance(value, (int, float))
            and not isinstance(value, bool)
            and math.isfinite(value)
            for value in embedding_list
        ):
            raise ValueError(
                "Embedding chứa giá trị không phải số hữu hạn."
            )

        # Chuẩn hóa L2
        float_values = [float(value) for value in embedding_list]
        norm = math.sqrt(sum(v * v for v in float_values))
        if norm > 0:
            float_values = [v / norm for v in float_values]
        return float_values


def get_relevant_sop(query: str, k: int = MAX_SOP_RESULTS) -> list[str]:
    """Giữ tương thích với nơi gọi cũ cần danh sách nội dung SOP dạng chuỗi."""
    results = AdvancedSOPRetriever().retrieve_relevant_sop(
        raw_review=query,
        top_k=k,
    )
    return [result["content"] for result in results]