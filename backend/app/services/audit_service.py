"""Ghi nhật ký kiểm toán phân tích vào Supabase."""

import asyncio
from typing import Any

from loguru import logger

try:
    from app.services.cache_service import supabase
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.services.cache_service import supabase


ANALYSIS_LOGS_TABLE = "analysis_logs"


def _insert_analysis_log(record: dict[str, Any]) -> None:
    supabase.table(ANALYSIS_LOGS_TABLE).insert(record).execute()


async def log_analysis_result(
    *,
    log_id: str,
    raw_review: str,
    category: str,
    urgency: str,
    response_draft: str,
    execution_time_ms: float,
    is_cached: bool,
) -> None:
    """Ghi một kết quả đã hoàn tất mà không chặn event loop của FastAPI."""
    record = {
        "id": log_id,
        "raw_review": raw_review,
        "category": category,
        "urgency": urgency,
        "response_draft": response_draft,
        "execution_time_ms": execution_time_ms,
        "is_cached": is_cached,
    }
    await asyncio.to_thread(_insert_analysis_log, record)
    logger.bind(
        agent_name="audit_service",
        execution_time_ms=execution_time_ms,
    ).info("Đã ghi audit log phân tích vào Supabase.")
