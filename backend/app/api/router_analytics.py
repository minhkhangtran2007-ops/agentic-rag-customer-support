"""Cung cấp thống kê tổng hợp và lịch sử phân tích gần nhất."""

import asyncio
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from loguru import logger
from pydantic import BaseModel

try:
    from app.services.supabase_client import supabase
    from app.core.security import require_api_key
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.services.supabase_client import supabase
    from backend.app.core.security import require_api_key


router = APIRouter(
    prefix="/api/v1",
    tags=["Analytics"],
    dependencies=[Depends(require_api_key)],
)


class RecentAnalysisLog(BaseModel):
    id: str
    log_id: str | None = None
    created_at: datetime
    customer_query: str
    intent: str
    execution_time_ms: float


class AnalyticsResponse(BaseModel):
    total_cases: int
    avg_latency_ms: float
    like_count: int
    dislike_count: int
    recent_logs: list[RecentAnalysisLog]


def _read_analytics() -> dict[str, Any]:
    logs_response = (
        supabase.table("analysis_logs")
        .select("*")
        .order("created_at", desc=True)
        .execute()
    )
    logs = logs_response.data or []
    if not isinstance(logs, list) or not all(
        isinstance(log, dict) for log in logs
    ):
        raise TypeError("analysis_logs query did not return a list of records.")

    like_count = 0
    dislike_count = 0
    try:
        like_response = (
            supabase.table("analysis_feedback")
            .select("*", count="exact", head=True)
            .eq("rating", "like")
            .execute()
        )
        dislike_response = (
            supabase.table("analysis_feedback")
            .select("*", count="exact", head=True)
            .eq("rating", "dislike")
            .execute()
        )
        like_count = like_response.count or 0
        dislike_count = dislike_response.count or 0
    except Exception as error:
        logger.bind(agent_name="analytics_api").opt(
            exception=error
        ).warning("Không thể truy vấn bảng analysis_feedback.")

    latencies = [
        float(log["execution_time_ms"])
        for log in logs
        if log.get("execution_time_ms") is not None
    ]
    return {
        "total_cases": len(logs),
        "avg_latency_ms": (
            sum(latencies) / len(latencies) if latencies else 0.0
        ),
        "like_count": like_count,
        "dislike_count": dislike_count,
        "recent_logs": [
            {
                "id": str(log.get("id", "")),
                "log_id": str(log.get("log_id") or log.get("id") or ""),
                "created_at": log.get("created_at"),
                "customer_query": log.get("raw_review") or "",
                "intent": log.get("category") or "general",
                "execution_time_ms": float(log.get("execution_time_ms") or 0.0),
            }
            for log in logs[:10]
        ],
    }


@router.get("/analytics", response_model=AnalyticsResponse)
async def get_analytics() -> AnalyticsResponse:
    """Trả thống kê phân tích đã lưu và tối đa mười trường hợp gần nhất."""
    try:
        payload = await asyncio.to_thread(_read_analytics)
        if isinstance(payload, list) and len(payload) == 1:
            payload = payload[0]
        if not isinstance(payload, dict):
            raise TypeError("Analytics RPC did not return a JSON object.")
        return AnalyticsResponse.model_validate(payload)
    except Exception as error:
        logger.bind(agent_name="analytics_api").opt(
            exception=error
        ).error("Không thể truy vấn thống kê phân tích từ Supabase.")
        raise HTTPException(
            status_code=503,
            detail=f"Không thể tải thống kê và lịch sử phân tích từ Supabase: {error}",
        ) from error
