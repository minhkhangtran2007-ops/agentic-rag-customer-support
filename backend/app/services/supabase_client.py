"""Khởi tạo một Supabase client dùng chung cho các dịch vụ backend."""

from supabase import Client, create_client

try:
    from app.core.config import settings
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.core.config import settings


supabase: Client = create_client(settings.SUPABASE_URL, settings.SUPABASE_KEY)
