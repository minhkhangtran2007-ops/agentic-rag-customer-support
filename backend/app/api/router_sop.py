"""API quản lý các quy định SOP trong kho vector."""

from typing import Any
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

try:
    from app.rag.sop_retriever import SOP_CATEGORIES
    from app.services.sop_service import (
        create_sop as create_sop_record,
        delete_sop,
        list_sops as list_sop_records,
        update_sop,
    )
    from app.core.security import require_api_key
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.rag.sop_retriever import (
        SOP_CATEGORIES,
    )
    from backend.app.services.sop_service import (
        create_sop as create_sop_record,
        delete_sop,
        list_sops as list_sop_records,
        update_sop,
    )
    from backend.app.core.security import require_api_key


router = APIRouter(
    prefix="/api/v1/sops",
    tags=["SOP"],
    dependencies=[Depends(require_api_key)],
)


class SopCreateRequest(BaseModel):
    """Thông tin tối thiểu để thêm một quy định SOP."""

    category: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=300)
    content: str = Field(min_length=1, max_length=20_000)


class SopUpdateRequest(BaseModel):
    category: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=300)
    content: str = Field(min_length=1, max_length=20_000)


def _normalize_sop_payload(
    payload: SopCreateRequest | SopUpdateRequest,
) -> dict[str, str]:
    category = payload.category.strip().lower()
    title = payload.title.strip()
    content = payload.content.strip()
    if category not in SOP_CATEGORIES:
        raise HTTPException(
            status_code=400,
            detail=(
                "Danh mục SOP không được hỗ trợ. "
                f"Chọn một trong: {', '.join(sorted(SOP_CATEGORIES))}."
            ),
        )
    if not title or not content:
        raise HTTPException(
            status_code=400,
            detail="Tiêu đề và nội dung SOP không được để trống.",
        )
    return {"category": category, "title": title, "content": content}


@router.get("")
def list_sops() -> list[dict[str, Any]]:
    """Lấy danh sách SOP hiện có, không trả về vector embedding."""
    try:
        return list_sop_records()
    except TypeError:
        raise HTTPException(
            status_code=502,
            detail="Dữ liệu SOP từ Supabase không đúng định dạng.",
        )


@router.post("", status_code=201)
def create_sop(payload: SopCreateRequest) -> dict[str, Any]:
    """Tạo embedding và thêm một SOP mới vào kho vector."""
    normalized = _normalize_sop_payload(payload)
    try:
        created = create_sop_record(
            normalized["category"],
            normalized["title"],
            normalized["content"],
        )
    except Exception as error:
        raise HTTPException(
            status_code=502,
            detail=f"Không thể tạo SOP: {error}",
        ) from error
    return {
        "id": created.get("id"),
        "sop_code": created.get("sop_code"),
        "category": created.get("category", normalized["category"]),
        "title": created.get("title", normalized["title"]),
        "content": created.get("content", normalized["content"]),
    }


@router.put("/{sop_id}")
def update_existing_sop(
    sop_id: str,
    payload: SopUpdateRequest,
) -> dict[str, Any]:
    """Cập nhật nội dung SOP và tạo lại embedding."""
    normalized = _normalize_sop_payload(payload)
    try:
        updated = update_sop(
            sop_id,
            normalized["category"],
            normalized["title"],
            normalized["content"],
        )
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(
            status_code=502,
            detail=f"Không thể cập nhật SOP: {error}",
        ) from error
    return {
        "id": updated.get("id", sop_id),
        "sop_code": updated.get("sop_code"),
        "category": updated.get("category", normalized["category"]),
        "title": updated.get("title", normalized["title"]),
        "content": updated.get("content", normalized["content"]),
    }


@router.delete("/{sop_id}")
def delete_existing_sop(sop_id: str) -> dict[str, Any]:
    """Xóa một SOP khỏi kho vector."""
    try:
        delete_sop(sop_id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(
            status_code=502,
            detail=f"Không thể xóa SOP: {error}",
        ) from error
    return {"deleted": True, "id": sop_id}
