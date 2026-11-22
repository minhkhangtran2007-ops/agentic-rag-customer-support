"""Quản lý tập trung cấu hình và biến môi trường cho Backend FastAPI."""

from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


DEFAULT_SUPABASE_URL = "http://127.0.0.1:54321"
DEFAULT_SUPABASE_KEY = "local-development-key-not-configured"


class Settings(BaseSettings):
    """Tập hợp cấu hình dùng chung để các thành phần hệ thống thống nhất cách đọc biến môi trường."""

    GROQ_API_KEY: str = ""
    APP_API_KEY: str = ""
    FRONTEND_URL: str | None = None
    ALLOWED_ORIGINS: str = ""
    EMBEDDING_MODEL: str = "nomic-ai/nomic-embed-text-v1.5"
    EMBEDDING_DIMENSIONS: int = 768
    PORT: int = 7860
    SUPABASE_URL: str = DEFAULT_SUPABASE_URL
    SUPABASE_KEY: str = DEFAULT_SUPABASE_KEY

    @field_validator("GROQ_API_KEY", mode="before")
    @classmethod
    def default_missing_groq_key(cls, value: str | None) -> str:
        """Cho phép khởi động không có Groq key; dịch vụ sẽ báo chưa sẵn sàng."""
        return value.strip() if isinstance(value, str) else ""

    @field_validator("APP_API_KEY", mode="before")
    @classmethod
    def normalize_app_api_key(cls, value: str | None) -> str:
        """Chuẩn hóa khóa API nhưng không tự sinh giá trị mặc định."""
        return value.strip() if isinstance(value, str) else ""

    @field_validator("SUPABASE_URL", mode="before")
    @classmethod
    def default_missing_supabase_url(cls, value: str | None) -> str:
        """Chỉ dùng Supabase local nếu URL không được cấu hình."""
        return (
            value.strip()
            if isinstance(value, str) and value.strip()
            else DEFAULT_SUPABASE_URL
        )

    @field_validator("SUPABASE_KEY", mode="before")
    @classmethod
    def default_missing_supabase_key(cls, value: str | None) -> str:
        """Không để cấu hình thiếu khóa làm hỏng import ứng dụng."""
        return (
            value.strip()
            if isinstance(value, str) and value.strip()
            else DEFAULT_SUPABASE_KEY
        )

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[3] / ".env",
        extra="ignore",
    )


settings = Settings()
