"""Lưu đệm kết quả phân tích phản hồi khách hàng bằng Supabase."""

import hashlib
from typing import Any

from loguru import logger
try:
    from app.services.supabase_client import supabase
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.services.supabase_client import supabase

CACHE_TABLE = "review_cache"


def _hash_text(text: str) -> str:
    """Chuẩn hóa văn bản rồi tạo khóa SHA256 ổn định để tra cứu bộ nhớ đệm.

    Chuyển nội dung về chữ thường và gộp mọi chuỗi khoảng trắng liên tiếp
    thành một dấu cách để cùng một phản hồi không bị lưu thành nhiều bản ghi
    bộ nhớ đệm chỉ vì khác chữ hoa/thường hoặc cách xuống dòng.
    """
    normalized_text = " ".join(text.lower().split())
    return hashlib.sha256(normalized_text.encode("utf-8")).hexdigest()


def get_cached_analysis(review_text: str) -> dict[str, Any] | None:
    """Đọc kết quả phân tích đã lưu để giảm độ trễ và tiết kiệm hạn mức Groq.

    Hàm băm phản hồi đã chuẩn hóa rồi truy vấn bảng ``review_cache`` theo
    ``hash_key``. Nếu cache không có kết quả, dữ liệu không đúng định dạng,
    hoặc Supabase gặp lỗi kết nối/truy vấn, hàm trả về ``None`` để luồng chính
    tiếp tục phân tích như bình thường thay vì làm gián đoạn yêu cầu.
    """
    # Cache miss hoặc dữ liệu cache không hợp lệ đều trả None để luồng phân tích chạy bình thường.
    try:
        hash_key = _hash_text(review_text)
        response = (
            supabase.table(CACHE_TABLE)
            .select("analysis_result")
            .eq("hash_key", hash_key)
            .limit(1)
            .execute()
        )
        rows = response.data
        if not isinstance(rows, list) or not rows:
            return None

        analysis_result = rows[0].get("analysis_result")
        if isinstance(analysis_result, dict):
            return analysis_result
        logger.bind(agent_name="cache_service").warning(
            "Bản ghi cache cho hash {} có analysis_result không hợp lệ.",
            hash_key,
        )
        return None
    except Exception as error:
        logger.bind(agent_name="cache_service").opt(
            exception=error
        ).warning("Không thể đọc cache từ Supabase; tiếp tục không dùng cache.")
        return None


def save_cached_analysis(
    review_text: str,
    analysis_result: dict[str, Any],
) -> bool:
    """Lưu hoặc cập nhật phân tích để các lần gọi sau không tốn hạn mức Groq.

    Ghi ``hash_key``, phản hồi gốc và kết quả JSON vào ``review_cache``; upsert
    theo khóa băm giúp cập nhật kết quả thay vì tạo bản ghi trùng. Trả ``True``
    khi Supabase thực hiện thành công; nếu lưu thất bại, ghi log và trả
    ``False``
    để lỗi cache không ảnh hưởng kết quả phân tích chính.
    """
    try:
        if not isinstance(analysis_result, dict):
            raise TypeError("analysis_result phải là một dict.")

        hash_key = _hash_text(review_text)
        supabase.table(CACHE_TABLE).upsert(
            {
                "hash_key": hash_key,
                "raw_review": review_text,
                "analysis_result": analysis_result,
            },
            on_conflict="hash_key",
        ).execute()
        return True
    except Exception as error:
        logger.bind(agent_name="cache_service").opt(
            exception=error
        ).warning("Không thể lưu cache phân tích vào Supabase.")
        return False
