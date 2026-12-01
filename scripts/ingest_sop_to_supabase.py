"""Cập nhật lại toàn bộ vector SOP trên Supabase qua REST API bằng Gemini Embedding (768 chiều)."""

import json
import math
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

TABLE_NAME = "sop_vectors"
GEMINI_MODEL = "gemini-embedding-001"
DIMENSIONS = 768


def load_env_file(env_path: str = ".env") -> None:
    """Đọc các biến từ file .env vào os.environ nếu chưa tồn tại."""
    path = Path(env_path)
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def get_gemini_document_embedding(text: str, api_key: str) -> list[float]:
    """Tạo vector 768 chiều cho tài liệu SOP bằng Gemini API và chuẩn hóa L2."""
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{GEMINI_MODEL}:embedContent?key={api_key}"
    )
    payload = json.dumps({
        "model": f"models/{GEMINI_MODEL}",
        "content": {"parts": [{"text": text}]},
        "taskType": "RETRIEVAL_DOCUMENT",
        "outputDimensionality": DIMENSIONS,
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
        raise RuntimeError(f"Gemini API HTTP {exc.code}: {detail}") from exc

    values = data.get("embedding", {}).get("values")
    if not isinstance(values, list) or len(values) != DIMENSIONS:
        raise ValueError(f"Embedding không hợp lệ: {data}")

    # Chuẩn hóa L2 giống hệt lúc truy vấn trong sop_retriever.py
    float_values = [float(v) for v in values]
    norm = math.sqrt(sum(v * v for v in float_values))
    if norm > 0:
        float_values = [v / norm for v in float_values]
    return float_values


def supabase_request(
    base_url: str,
    api_key: str,
    method: str,
    endpoint: str,
    body: dict | None = None,
) -> list[dict]:
    """Gọi trực tiếp Supabase PostgREST API bằng thư viện chuẩn Python."""
    url = f"{base_url.rstrip('/')}/rest/v1/{endpoint}"
    headers = {
        "apikey": api_key,
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else []
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Supabase REST HTTP {exc.code}: {detail}") from exc


def main() -> None:
    load_env_file(".env")

    supabase_url = os.getenv("SUPABASE_URL")
    supabase_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_KEY")
    gemini_api_key = os.getenv("GEMINI_API_KEY")

    if not supabase_url or not supabase_key:
        raise RuntimeError("Thiếu SUPABASE_URL hoặc SUPABASE_KEY trong file .env")
    if not gemini_api_key:
        raise RuntimeError("Thiếu GEMINI_API_KEY trong file .env")

    # 1. Lấy toàn bộ bản ghi SOP đang có trên Supabase
    rows = supabase_request(
        supabase_url,
        supabase_key,
        method="GET",
        endpoint=f"{TABLE_NAME}?select=id,sop_code,title,content",
    )

    if not rows:
        print(f"Không tìm thấy dữ liệu trong bảng '{TABLE_NAME}'.")
        return

    print(f"Tìm thấy {len(rows)} tài liệu SOP. Bắt đầu cập nhật embedding...")

    # 2. Tạo vector mới và cập nhật từng dòng qua PATCH
    for idx, row in enumerate(rows, start=1):
        doc_text = f"{row.get('title', '')}\n{row.get('content', '')}".strip()
        new_embedding = get_gemini_document_embedding(doc_text, gemini_api_key)

        row_id = urllib.parse.quote(str(row["id"]), safe="")
        supabase_request(
            supabase_url,
            supabase_key,
            method="PATCH",
            endpoint=f"{TABLE_NAME}?id=eq.{row_id}",
            body={"embedding": new_embedding},
        )

        print(f"[{idx}/{len(rows)}] Đã cập nhật SOP: {row.get('sop_code')} - {row.get('title')}")
        time.sleep(0.3)

    print("Hoàn tất đồng bộ toàn bộ vector SOP sang Gemini Embedding 768 chiều!")


if __name__ == "__main__":
    main()