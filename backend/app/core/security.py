"""Dependencies bảo vệ các API nghiệp vụ bằng API key."""

import secrets

from fastapi import Depends, HTTPException, status
from fastapi.security import APIKeyHeader

try:
    from app.core.config import settings
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.core.config import settings


api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)


def require_api_key(
    api_key: str | None = Depends(api_key_header),
) -> None:
    """Từ chối request nếu thiếu hoặc không khớp API key cấu hình."""
    configured_key = settings.APP_API_KEY.strip()
    if not configured_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="API key của ứng dụng chưa được cấu hình.",
        )
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Thiếu header X-API-Key để truy cập API.",
        )
    if not secrets.compare_digest(api_key, configured_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="X-API-Key không hợp lệ.",
        )
