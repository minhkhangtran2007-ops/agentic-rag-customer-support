"""Endpoint kiểm tra sức khỏe các dịch vụ phụ thuộc."""

import asyncio
from datetime import UTC, datetime
from time import perf_counter
from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from loguru import logger

try:
    from app.rag.sop_retriever import supabase
    from app.services.llm_service import get_groq_client
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.rag.sop_retriever import supabase
    from backend.app.services.llm_service import get_groq_client


router = APIRouter(prefix="/api/v1", tags=["Health"])


def _check_supabase() -> bool:
    try:
        supabase.table("sop_vectors").select("content").limit(1).execute()
        return True
    except Exception as error:
        logger.bind(agent_name="health_check").error(
            "Kiểm tra Supabase thất bại: {}",
            error,
        )
        return False


def _check_groq() -> bool:
    try:
        get_groq_client().models.list()
        return True
    except Exception as error:
        logger.bind(agent_name="health_check").error(
            "Kiểm tra Groq thất bại: {}",
            error,
        )
        return False


@router.get("/health")
async def check_system_health() -> JSONResponse:
    """Kiểm tra Supabase và Groq rồi trả trạng thái tổng thể của API."""
    started_at = perf_counter()
    supabase_connected, groq_connected = await asyncio.gather(
        asyncio.to_thread(_check_supabase),
        asyncio.to_thread(_check_groq),
    )
    healthy = supabase_connected and groq_connected
    execution_time_ms = (perf_counter() - started_at) * 1000
    health_data: dict[str, Any] = {
        "status": "healthy" if healthy else "unhealthy",
        "supabase_db": (
            "connected" if supabase_connected else "disconnected"
        ),
        "groq_api": "connected" if groq_connected else "disconnected",
        "timestamp": datetime.now(UTC).isoformat(),
    }
    logger.bind(
        agent_name="health_check",
        execution_time_ms=execution_time_ms,
    ).log(
        "INFO" if healthy else "ERROR",
        "Kiểm tra sức khỏe hệ thống {}.",
        "thành công" if healthy else "thất bại",
    )
    return JSONResponse(
        content=health_data,
        status_code=200 if healthy else 503,
    )
