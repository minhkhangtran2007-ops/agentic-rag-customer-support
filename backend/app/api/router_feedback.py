"""API ghi nhận đánh giá của nhân viên cho kết quả phân tích."""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from loguru import logger
from pydantic import BaseModel, ConfigDict, Field, field_validator

try:
    from app.services.cache_service import supabase
    from app.core.security import require_api_key
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.services.cache_service import supabase
    from backend.app.core.security import require_api_key


router = APIRouter(
    prefix="/api/v1",
    tags=["Feedback"],
    dependencies=[Depends(require_api_key)],
)


class FeedbackRequest(BaseModel):
    """Đánh giá của nhân viên cho một nhật ký phân tích."""

    model_config = ConfigDict(extra="forbid")

    log_id: str
    rating: Literal["like", "dislike"]
    edited_response: str | None = Field(default=None, max_length=10000)
    comment: str | None = Field(default=None, max_length=2000)

    @field_validator("log_id")
    @classmethod
    def validate_log_id(cls, value: str) -> str:
        try:
            return str(UUID(value.strip()))
        except ValueError as error:
            raise ValueError("log_id phải là UUID hợp lệ.") from error

    @field_validator("comment")
    @classmethod
    def normalize_comment(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized_value = value.strip()
        return normalized_value or None


@router.post("/feedback")
def submit_feedback(request: FeedbackRequest) -> dict[str, str]:
    """Lưu đánh giá vào bảng analysis_feedback trên Supabase."""
    record = request.model_dump(exclude_none=True)
    try:
        supabase.table("analysis_feedback").insert(record).execute()
    except Exception as error:
        logger.bind(agent_name="feedback_api").opt(
            exception=error
        ).warning(
            "Không thể lưu đánh giá vào Supabase."
        )
        raise HTTPException(
            status_code=500,
            detail=(
                "Không thể lưu đánh giá vào cơ sở dữ liệu. "
                "Vui lòng thử lại."
            ),
        ) from error

    logger.bind(agent_name="feedback_api").info(
        "Đã lưu đánh giá {} cho nhật ký {}.",
        request.rating,
        request.log_id or "không có log_id",
    )
    return {
        "status": "success",
        "message": "Cảm ơn bạn đã đánh giá!",
    }
