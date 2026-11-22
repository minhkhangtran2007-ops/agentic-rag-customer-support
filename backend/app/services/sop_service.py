"""Dịch vụ CRUD cho kho SOP Supabase."""

from typing import Any
from uuid import uuid4

try:
    from app.rag.sop_retriever import AdvancedSOPRetriever
    from app.services.supabase_client import supabase
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.rag.sop_retriever import AdvancedSOPRetriever
    from backend.app.services.supabase_client import supabase


def _normalize_sop_id(sop_id: str) -> str | int:
    return int(sop_id) if sop_id.isdigit() else sop_id


def list_sops() -> list[dict[str, Any]]:
    response = (
        supabase.table("sop_vectors")
        .select("id, sop_code, category, title, content")
        .order("id")
        .execute()
    )
    if not isinstance(response.data, list):
        raise TypeError("Dữ liệu SOP từ Supabase không đúng định dạng.")
    return response.data


def create_sop(category: str, title: str, content: str) -> dict[str, Any]:
    sop_code = f"WEB_{uuid4().hex[:16]}"
    embedding = AdvancedSOPRetriever._embed_query(f"{title}\n{content}")
    record = {
        "sop_code": sop_code,
        "category": category,
        "title": title,
        "content": content,
        "metadata": {
            "policy_id": sop_code,
            "category": category,
            "title": title,
        },
        "embedding": embedding,
    }
    response = supabase.table("sop_vectors").insert(record).execute()
    if not isinstance(response.data, list) or not response.data:
        raise RuntimeError("Supabase không trả về SOP vừa tạo.")
    return response.data[0]


def update_sop(
    sop_id: str,
    category: str,
    title: str,
    content: str,
) -> dict[str, Any]:
    normalized_id = _normalize_sop_id(sop_id)
    existing = (
        supabase.table("sop_vectors")
        .select("id, sop_code")
        .eq("id", normalized_id)
        .execute()
    )
    if not isinstance(existing.data, list) or not existing.data:
        raise LookupError("Không tìm thấy SOP cần cập nhật.")

    sop_code = existing.data[0].get("sop_code")
    embedding = AdvancedSOPRetriever._embed_query(f"{title}\n{content}")
    record = {
        "category": category,
        "title": title,
        "content": content,
        "metadata": {
            "policy_id": sop_code,
            "category": category,
            "title": title,
        },
        "embedding": embedding,
    }
    response = (
        supabase.table("sop_vectors")
        .update(record)
        .eq("id", normalized_id)
        .execute()
    )
    if not isinstance(response.data, list) or not response.data:
        raise RuntimeError("Supabase không trả về SOP sau khi cập nhật.")
    return response.data[0]


def delete_sop(sop_id: str) -> None:
    normalized_id = _normalize_sop_id(sop_id)
    existing = (
        supabase.table("sop_vectors")
        .select("id")
        .eq("id", normalized_id)
        .execute()
    )
    if not isinstance(existing.data, list) or not existing.data:
        raise LookupError("Không tìm thấy SOP cần xóa.")
    supabase.table("sop_vectors").delete().eq("id", normalized_id).execute()
