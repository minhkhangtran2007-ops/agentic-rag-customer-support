"""Điểm khởi chạy ứng dụng API FastAPI cho hệ thống CSKH RAG."""

import asyncio

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from loguru import logger
from starlette.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from slowapi.extension import _rate_limit_exceeded_handler

try:
    from app.core.logging_config import configure_logging
    from app.core.config import settings

    configure_logging()

    from app.api.router_analyze import router as analyze_router
    from app.api.router_analytics import router as analytics_router
    from app.api.router_feedback import router as feedback_router
    from app.api.router_health import router as health_router
    from app.api.router_sop import router as sop_router
    from app.core.rate_limiter import limiter
    from app.rag.sop_retriever import AdvancedSOPRetriever
    from app.services.llm_service import CANDIDATE_MODELS, get_groq_client
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.core.logging_config import configure_logging
    from backend.app.core.config import settings

    configure_logging()

    from backend.app.api.router_analyze import router as analyze_router
    from backend.app.api.router_analytics import router as analytics_router
    from backend.app.api.router_feedback import router as feedback_router
    from backend.app.api.router_health import router as health_router
    from backend.app.api.router_sop import router as sop_router
    from backend.app.core.rate_limiter import limiter
    from backend.app.rag.sop_retriever import AdvancedSOPRetriever
    from backend.app.services.llm_service import (
        CANDIDATE_MODELS,
        get_groq_client,
    )


app = FastAPI(title="CSKH RAG System API", version="1.0.0")
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

allowed_origins = ["http://localhost:3000"]
if settings.ALLOWED_ORIGINS:
    for origin in settings.ALLOWED_ORIGINS.split(","):
        origin = origin.strip().rstrip("/")
        if origin and origin not in allowed_origins:
            allowed_origins.append(origin)
if settings.FRONTEND_URL and settings.FRONTEND_URL.strip():
    frontend_origin = settings.FRONTEND_URL.strip().rstrip("/")
    if frontend_origin not in allowed_origins:
        allowed_origins.append(frontend_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"https://([a-zA-Z0-9-]+\.)*vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def warm_up_services() -> None:
    """Khởi tạo trước vector embedding và danh sách model Groq cố định."""
    try:
        await asyncio.to_thread(
            AdvancedSOPRetriever._embed_query,
            "Khởi động mô hình embedding.",
        )
        logger.bind(agent_name="embedding_warmup").info(
            "Embedding model warm-up hoàn tất."
        )
    except Exception as error:
        logger.bind(agent_name="embedding_warmup").warning(
            "Embedding model warm-up thất bại; lần truy vấn sau sẽ thử lại: {}",
            error,
        )

    try:
        await asyncio.to_thread(get_groq_client)
    except Exception as error:
        logger.bind(agent_name="groq_model_warmup").warning(
            "Groq model warm-up thất bại; thứ tự candidate vẫn được giữ: {}",
            error,
        )
    print(f"CANDIDATE_MODELS: {CANDIDATE_MODELS}", flush=True)


@app.exception_handler(Exception)
async def handle_unexpected_exception(
    request: Request,
    exc: Exception,
) -> JSONResponse:
    """Trả lỗi hệ thống thành JSON và ghi chi tiết vào log backend."""
    logger.bind(agent_name="exception_handler").opt(exception=exc).error(
        "Lỗi không xử lý được tại {} {}.",
        request.method,
        request.url.path,
    )
    return JSONResponse(
        status_code=500,
        content={"detail": str(exc)},
    )


app.include_router(analyze_router)
app.include_router(analytics_router)
app.include_router(feedback_router)
app.include_router(health_router)
app.include_router(sop_router)


@app.get("/")
def health_check() -> dict[str, str]:
    """Báo trạng thái sẵn sàng của máy chủ."""
    logger.bind(agent_name="health_check", execution_time_ms=0.0).info(
        "Health check cơ bản thành công."
    )
    return {"status": "online", "system": "CSKH RAG Engine ready"}
