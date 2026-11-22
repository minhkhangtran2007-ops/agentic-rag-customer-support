"""Cung cấp các công cụ tra cứu chỉ đọc, dựa trên dữ liệu Supabase."""

import re
from typing import Any

try:
    from app.services.supabase_client import supabase
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.services.supabase_client import supabase


ORDER_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
ORDER_COLUMNS = (
    "order_id,customer_tier,product_name,order_value,status,"
    "shipping_region,created_at,note"
)

TOOLS_SCHEMA = [
    {
        "type": "function",
        "function": {
            "name": "check_order_status",
            "description": (
                "Tra cứu trạng thái và thông tin của một đơn hàng hiện có. "
                "Dùng khi khách cung cấp mã đơn; đây là thao tác chỉ đọc."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "order_id": {
                        "type": "string",
                        "description": (
                            "Mã đơn hàng, có thể có dấu # và khoảng trắng."
                        ),
                    }
                },
                "required": ["order_id"],
                "additionalProperties": False,
            },
        },
    }
]


def normalize_order_id(order_id: str) -> str:
    """Chuẩn hóa dấu thăng và khoảng trắng, sau đó kiểm tra mã đơn."""
    if not isinstance(order_id, str):
        raise TypeError("order_id phải là chuỗi.")

    normalized_order_id = "".join(order_id.replace("#", "").split())
    if not ORDER_ID_PATTERN.fullmatch(normalized_order_id):
        raise ValueError("Mã đơn hàng không hợp lệ.")
    return normalized_order_id


def check_order_status(order_id: str) -> dict[str, Any]:
    """Tra cứu đơn hàng; trả thông báo rõ nếu mã không tồn tại."""
    normalized_order_id = normalize_order_id(order_id)
    response = (
        supabase.table("orders")
        .select(ORDER_COLUMNS)
        .eq("order_id", normalized_order_id)
        .limit(1)
        .execute()
    )
    if not isinstance(response.data, list):
        raise TypeError("Truy vấn orders phải trả về danh sách kết quả.")
    if not response.data:
        return {
            "found": False,
            "message": f"Không tìm thấy đơn hàng có mã {normalized_order_id}.",
        }

    order = response.data[0]
    if not isinstance(order, dict):
        raise TypeError("Bản ghi orders trả về không hợp lệ.")
    missing_columns = set(ORDER_COLUMNS.split(",")) - order.keys()
    if missing_columns:
        raise ValueError(
            "Bản ghi orders thiếu cột: "
            f"{', '.join(sorted(missing_columns))}."
        )
    return {"found": True, "order": order}
