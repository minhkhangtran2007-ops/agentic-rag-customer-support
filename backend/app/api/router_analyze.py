"""API phân tích phản hồi khách hàng bằng phân loại, RAG và tư vấn CSKH."""

import asyncio
import json
from threading import Event
from time import perf_counter
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from loguru import logger
from pydantic import BaseModel, Field, field_validator
from starlette.responses import StreamingResponse

try:
    from app.agents.advisor_agent import (
        generate_response_plan as generate_advice,
    )
    from app.agents.classifier_agent import (
        classify_review,
        contains_prompt_injection,
    )
    from app.agents.intent_agent import run_intent_tool_step
    from app.core.rate_limiter import limiter
    from app.core.security import require_api_key
    from app.rag.sop_retriever import AdvancedSOPRetriever
    from app.services.audit_service import log_analysis_result
    from app.services.cache_service import (
        get_cached_analysis,
        save_cached_analysis,
    )
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.agents.advisor_agent import (
        generate_response_plan as generate_advice,
    )
    from backend.app.agents.classifier_agent import (
        classify_review,
        contains_prompt_injection,
    )
    from backend.app.agents.intent_agent import run_intent_tool_step
    from backend.app.core.rate_limiter import limiter
    from backend.app.core.security import require_api_key
    from backend.app.rag.sop_retriever import AdvancedSOPRetriever
    from backend.app.services.audit_service import log_analysis_result
    from backend.app.services.cache_service import (
        get_cached_analysis,
        save_cached_analysis,
    )


router = APIRouter(
    prefix="/api/v1",
    tags=["CSKH RAG System"],
    dependencies=[Depends(require_api_key)],
)


class AnalyzeRequest(BaseModel):
    """Nội dung phản hồi thô cần phân tích."""

    raw_review: str = Field(min_length=1)

    @field_validator("raw_review")
    @classmethod
    def validate_raw_review(cls, value: str) -> str:
        """Từ chối phản hồi chỉ chứa khoảng trắng."""
        normalized_value = value.strip()
        if not normalized_value:
            raise ValueError("Nội dung phản hồi không được để trống.")
        return normalized_value


class AnalyzeResponse(BaseModel):
    """Kết quả phân loại, truy xuất SOP và phương án phản hồi khách hàng."""

    raw_review: str
    category: str
    issue_summary: str
    urgency_level: str
    retrieved_sop: list[dict[str, Any]]
    proposed_solution: list[str]
    response_draft: str
    agent_steps: list[dict[str, str]] = Field(default_factory=list)
    safety_warning: str | None = None
    is_cached: bool
    execution_time_ms: float
    log_id: str


async def _write_audit_log_safely(response: AnalyzeResponse) -> None:
    """Ghi audit độc lập; lỗi lưu trữ không ảnh hưởng kết quả phân tích."""
    started_at = perf_counter()
    try:
        await log_analysis_result(
            log_id=response.log_id,
            raw_review=response.raw_review,
            category=response.category,
            urgency=response.urgency_level,
            response_draft=response.response_draft,
            execution_time_ms=response.execution_time_ms,
            is_cached=response.is_cached,
        )
    except Exception as error:
        logger.bind(
            agent_name="analyze_api",
            execution_time_ms=response.execution_time_ms,
        ).opt(exception=error).warning(
            "Không thể ghi audit log phân tích; vẫn trả kết quả cho người dùng."
        )
    finally:
        logger.bind(
            agent_name="analyze_api",
            background_task_duration_ms=(
                perf_counter() - started_at
            ) * 1000,
        ).info("Audit log background task đã kết thúc.")


def _save_cached_analysis_safely(
    raw_review: str,
    response_data: dict[str, Any],
    execution_time_ms: float,
) -> None:
    """Lưu cache sau khi trả response mà không làm mất kết quả đã tạo."""
    started_at = perf_counter()
    try:
        if not save_cached_analysis(raw_review, response_data):
            logger.bind(
                agent_name="analyze_api",
                execution_time_ms=execution_time_ms,
            ).warning("Supabase cache write background task không thành công.")
    except Exception as error:
        logger.bind(
            agent_name="analyze_api",
            execution_time_ms=execution_time_ms,
        ).opt(exception=error).warning(
            "Supabase cache write background task thất bại."
        )
    finally:
        logger.bind(
            agent_name="analyze_api",
            background_task_duration_ms=(
                perf_counter() - started_at
            ) * 1000,
        ).info("Supabase cache write background task đã kết thúc.")


def _log_latency_profile(
    timings: dict[str, float],
    *,
    total_ms: float,
    endpoint: str = "/api/v1/analyze",
) -> None:
    """Ghi các thời lượng tường minh của từng bước xử lý request."""
    print(
        f"[1] Guardrail time: {timings['guardrail']:.2f} ms",
        flush=True,
    )
    print(
        f"[2] Supabase Cache Search time: {timings['cache']:.2f} ms",
        flush=True,
    )
    print(
        f"[3] Classifier Agent (LLM) time: "
        f"{timings['classifier']:.2f} ms",
        flush=True,
    )
    print(
        f"[4] Intent Tool + Hybrid Search parallel time: "
        f"{max(timings['tool_execution'], timings['sop_retrieval']):.2f} ms "
        f"(tool: {timings['tool_execution']:.2f} ms, "
        f"SOP: {timings['sop_retrieval']:.2f} ms)",
        flush=True,
    )
    print(
        f"[5] Draft + Conditional Critic + Refinement time: "
        f"{timings['advisor']:.2f} ms",
        flush=True,
    )
    print(
        "[6] Audit log and cache write: scheduled after HTTP response",
        flush=True,
    )
    print(
        f"POST {endpoint} total time: {total_ms:.2f} ms",
        flush=True,
    )


def _sse_event(event_type: str, data: Any) -> str:
    event = {"type": event_type, "data": jsonable_encoder(data)}
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"


@router.post("/analyze", response_model=AnalyzeResponse)
@limiter.limit("20/minute")
async def analyze_review(
    request: Request,
    body: AnalyzeRequest,
    background_tasks: BackgroundTasks,
) -> AnalyzeResponse:
    """Chạy pipeline phân tích phản hồi, tái sử dụng cache nếu có."""
    started_at = perf_counter()
    raw_review = body.raw_review
    log_id = str(uuid4())
    timings = {
        "guardrail": 0.0,
        "cache": 0.0,
        "classifier": 0.0,
        "tool_execution": 0.0,
        "sop_retrieval": 0.0,
        "advisor": 0.0,
    }
    latency_profile_logged = False

    try:
        phase_started_at = perf_counter()
        try:
            is_prompt_injection = contains_prompt_injection(raw_review)
        finally:
            timings["guardrail"] = (
                perf_counter() - phase_started_at
            ) * 1000

        phase_started_at = perf_counter()
        try:
            cached_result = (
                None
                if is_prompt_injection
                else await asyncio.to_thread(get_cached_analysis, raw_review)
            )
        finally:
            timings["cache"] = (
                perf_counter() - phase_started_at
            ) * 1000
        if cached_result is not None:
            elapsed_ms = (perf_counter() - started_at) * 1000
            cached_response = AnalyzeResponse.model_validate(
                {
                    **cached_result,
                    "raw_review": raw_review,
                    "is_cached": True,
                    "execution_time_ms": elapsed_ms,
                    "log_id": log_id,
                }
            )
            background_tasks.add_task(
                _write_audit_log_safely,
                cached_response,
            )
            logger.bind(
                agent_name="analyze_api",
                execution_time_ms=cached_response.execution_time_ms,
            ).info("Phân tích phản hồi hoàn tất từ cache.")
            return cached_response

        phase_started_at = perf_counter()
        try:
            classification = await asyncio.to_thread(
                classify_review,
                raw_review,
            )
        finally:
            timings["classifier"] = (
                perf_counter() - phase_started_at
            ) * 1000
        detected_category = classification["category"]
        detected_categories = classification.get(
            "categories",
            [detected_category],
        )
        issue_summary = classification["issue_summary"]
        urgency_level = classification["priority"]

        safety_warning = classification.get("safety_warning")
        if safety_warning:
            elapsed_ms = (perf_counter() - started_at) * 1000
            response_data = {
                "log_id": log_id,
                "raw_review": raw_review,
                "category": detected_category,
                "issue_summary": issue_summary,
                "urgency_level": urgency_level,
                "retrieved_sop": [],
                "proposed_solution": [
                    "Không xử lý nội dung có dấu hiệu can thiệp chỉ dẫn của hệ thống.",
                    "Chuyển yêu cầu để nhân viên kiểm tra thủ công.",
                ],
                "response_draft": (
                    "Yêu cầu chưa được phân tích tự động và cần được kiểm tra "
                    "thủ công."
                ),
                "agent_steps": [
                    {
                        "step": "guardrail",
                        "status": "blocked",
                        "detail": "Yêu cầu bị chặn do dấu hiệu prompt injection.",
                    }
                ],
                "safety_warning": safety_warning,
                "is_cached": False,
                "execution_time_ms": elapsed_ms,
            }
            response = AnalyzeResponse.model_validate(response_data)
            background_tasks.add_task(
                _save_cached_analysis_safely,
                raw_review,
                response_data,
                response.execution_time_ms,
            )
            background_tasks.add_task(
                _write_audit_log_safely,
                response,
            )
            logger.bind(
                agent_name="analyze_api",
                execution_time_ms=response.execution_time_ms,
            ).info("Phân tích phản hồi bị chặn bởi guardrail.")
            return response

        agent_steps = [
            {
                "step": "intent_classification",
                "status": "completed",
                "detail": (
                    "Đã phân loại các ý định vào nhóm "
                    f"{', '.join(detected_categories)}."
                ),
            }
        ]

        def retrieve_sop() -> list[dict[str, Any]]:
            query_embedding = AdvancedSOPRetriever._embed_query(raw_review)
            return AdvancedSOPRetriever().retrieve_relevant_sop(
                raw_review,
                detected_categories,
                top_k=2,
                query_embedding=query_embedding,
            )

        def run_timed(function: Any, *args: Any) -> tuple[Any, float]:
            phase_started_at = perf_counter()
            result = function(*args)
            return result, (perf_counter() - phase_started_at) * 1000

        (intent_result, tool_elapsed_ms), (
            retrieved_sop,
            sop_elapsed_ms,
        ) = await asyncio.gather(
            # Chạy song song tra cứu đơn hàng và truy xuất SOP để giảm tổng thời gian.
            asyncio.to_thread(
                run_timed,
                run_intent_tool_step,
                raw_review,
                classification,
            ),
            asyncio.to_thread(run_timed, retrieve_sop),
        )
        timings["tool_execution"] = tool_elapsed_ms
        timings["sop_retrieval"] = sop_elapsed_ms
        agent_steps.extend(intent_result["agent_steps"])
        agent_steps.append(
            {
                "step": "hybrid_search",
                "status": "completed",
                "detail": (
                    f"Đã tìm {len(retrieved_sop)} SOP, lọc theo "
                    f"categories {', '.join(detected_categories)}."
                ),
            }
        )
        phase_started_at = perf_counter()
        try:
            advice = await asyncio.to_thread(
                generate_advice,
                raw_review,
                classification,
                retrieved_sop,
                intent_result["order_data"],
                agent_steps,
            )
        finally:
            timings["advisor"] = (
                perf_counter() - phase_started_at
            ) * 1000
        elapsed_ms = (perf_counter() - started_at) * 1000
        response_data = {
            "log_id": log_id,
            "raw_review": raw_review,
            "category": detected_category,
            "issue_summary": issue_summary,
            "urgency_level": urgency_level,
            "retrieved_sop": retrieved_sop,
            "proposed_solution": advice["action_plan"],
            "response_draft": advice["response_draft"],
            "agent_steps": advice["agent_steps"],
            "safety_warning": None,
            "is_cached": False,
            "execution_time_ms": elapsed_ms,
        }

        response = AnalyzeResponse.model_validate(response_data)
        background_tasks.add_task(
            _save_cached_analysis_safely,
            raw_review,
            response_data,
            response.execution_time_ms,
        )
        background_tasks.add_task(
            _write_audit_log_safely,
            response,
        )
        logger.bind(
            agent_name="analyze_api",
            execution_time_ms=response.execution_time_ms,
        ).info("Phân tích phản hồi hoàn tất.")
        return response
    except HTTPException:
        _log_latency_profile(
            timings,
            total_ms=(perf_counter() - started_at) * 1000,
        )
        latency_profile_logged = True
        raise
    except Exception as error:
        elapsed_ms = (perf_counter() - started_at) * 1000
        _log_latency_profile(timings, total_ms=elapsed_ms)
        latency_profile_logged = True
        logger.bind(
            agent_name="analyze_api",
            execution_time_ms=elapsed_ms,
        ).exception("Phân tích hoặc ghi audit log thất bại: {}", error)
        raise HTTPException(
            status_code=500,
            detail=f"Đã xảy ra lỗi hệ thống khi phân tích phản hồi: {error}",
        ) from error
    finally:
        if not latency_profile_logged:
            _log_latency_profile(
                timings,
                total_ms=(perf_counter() - started_at) * 1000,
            )


@router.post("/analyze/stream")
@limiter.limit("20/minute")
async def analyze_review_stream(
    request: Request,
    body: AnalyzeRequest,
    background_tasks: BackgroundTasks,
) -> StreamingResponse:
    """Truyền tiến trình phân tích và bản nháp phản hồi theo luồng SSE."""
    started_at = perf_counter()
    raw_review = body.raw_review
    log_id = str(uuid4())
    timings = {
        "guardrail": 0.0,
        "cache": 0.0,
        "classifier": 0.0,
        "tool_execution": 0.0,
        "sop_retrieval": 0.0,
        "advisor": 0.0,
    }

    async def stream_events():
        try:
            phase_started_at = perf_counter()
            try:
                is_prompt_injection = await asyncio.to_thread(
                    contains_prompt_injection,
                    raw_review,
                )
            finally:
                timings["guardrail"] = (
                    perf_counter() - phase_started_at
                ) * 1000

            phase_started_at = perf_counter()
            try:
                cached_result = (
                    None
                    if is_prompt_injection
                    else await asyncio.to_thread(
                        get_cached_analysis,
                        raw_review,
                    )
                )
            finally:
                timings["cache"] = (
                    perf_counter() - phase_started_at
                ) * 1000

            if cached_result is not None:
                cached_response = AnalyzeResponse.model_validate(
                    {
                        **cached_result,
                        "raw_review": raw_review,
                        "is_cached": True,
                        "execution_time_ms": (
                            perf_counter() - started_at
                        )
                        * 1000,
                        "log_id": log_id,
                    }
                )
                background_tasks.add_task(
                    _write_audit_log_safely,
                    cached_response,
                )
                yield _sse_event(
                    "cache_hit",
                    cached_response.model_dump(mode="json"),
                )
                return

            phase_started_at = perf_counter()
            try:
                classification = await asyncio.to_thread(
                    classify_review,
                    raw_review,
                )
            finally:
                timings["classifier"] = (
                    perf_counter() - phase_started_at
                ) * 1000

            detected_category = classification["category"]
            issue_summary = classification["issue_summary"]
            urgency_level = classification["priority"]
            safety_warning = classification.get("safety_warning")
            yield _sse_event(
                "classification",
                {
                    "category": detected_category,
                    "categories": classification.get(
                        "categories",
                        [detected_category],
                    ),
                    "issue_summary": issue_summary,
                    "urgency_level": urgency_level,
                    "safety_warning": safety_warning,
                },
            )

            if safety_warning:
                elapsed_ms = (perf_counter() - started_at) * 1000
                response_data = {
                    "log_id": log_id,
                    "raw_review": raw_review,
                    "category": detected_category,
                    "issue_summary": issue_summary,
                    "urgency_level": urgency_level,
                    "retrieved_sop": [],
                    "proposed_solution": [
                        "Không xử lý nội dung có dấu hiệu can thiệp chỉ dẫn của hệ thống.",
                        "Chuyển yêu cầu để nhân viên kiểm tra thủ công.",
                    ],
                    "response_draft": (
                        "Yêu cầu chưa được phân tích tự động và cần được "
                        "kiểm tra thủ công."
                    ),
                    "agent_steps": [
                        {
                            "step": "guardrail",
                            "status": "blocked",
                            "detail": (
                                "Yêu cầu bị chặn do dấu hiệu prompt injection."
                            ),
                        }
                    ],
                    "safety_warning": safety_warning,
                    "is_cached": False,
                    "execution_time_ms": elapsed_ms,
                }
                response = AnalyzeResponse.model_validate(response_data)
                background_tasks.add_task(
                    _save_cached_analysis_safely,
                    raw_review,
                    response_data,
                    response.execution_time_ms,
                )
                background_tasks.add_task(
                    _write_audit_log_safely,
                    response,
                )
                yield _sse_event(
                    "complete",
                    response.model_dump(mode="json"),
                )
                return

            detected_categories = classification.get(
                "categories",
                [detected_category],
            )
            agent_steps = [
                {
                    "step": "intent_classification",
                    "status": "completed",
                    "detail": (
                        "Đã phân loại các ý định vào nhóm "
                        f"{', '.join(detected_categories)}."
                    ),
                }
            ]

            def retrieve_sop() -> list[dict[str, Any]]:
                query_embedding = AdvancedSOPRetriever._embed_query(
                    raw_review
                )
                return AdvancedSOPRetriever().retrieve_relevant_sop(
                    raw_review,
                    detected_categories,
                    top_k=2,
                    query_embedding=query_embedding,
                )

            def run_timed(
                function: Any,
                *args: Any,
            ) -> tuple[Any, float]:
                phase_started_at = perf_counter()
                result = function(*args)
                return result, (perf_counter() - phase_started_at) * 1000

            (intent_result, tool_elapsed_ms), (
                retrieved_sop,
                sop_elapsed_ms,
            ) = await asyncio.gather(
                asyncio.to_thread(
                    run_timed,
                    run_intent_tool_step,
                    raw_review,
                    classification,
                ),
                asyncio.to_thread(run_timed, retrieve_sop),
            )
            timings["tool_execution"] = tool_elapsed_ms
            timings["sop_retrieval"] = sop_elapsed_ms
            agent_steps.extend(intent_result["agent_steps"])
            agent_steps.append(
                {
                    "step": "hybrid_search",
                    "status": "completed",
                    "detail": (
                        f"Đã tìm {len(retrieved_sop)} SOP, lọc theo "
                        f"categories {', '.join(detected_categories)}."
                    ),
                }
            )
            yield _sse_event(
                "retrieval",
                {
                    "retrieved_sop": retrieved_sop,
                    "agent_steps": agent_steps,
                },
            )

            loop = asyncio.get_running_loop()
            draft_queue: asyncio.Queue[
                tuple[str, bool] | None
            ] = asyncio.Queue()
            stream_active = Event()
            stream_active.set()

            def queue_draft_chunk(text: str, reset: bool) -> None:
                # Chuyển callback từ luồng model sang event loop SSE theo cơ chế thread-safe.
                if not stream_active.is_set():
                    return
                try:
                    loop.call_soon_threadsafe(
                        draft_queue.put_nowait,
                        (text, reset),
                    )
                except RuntimeError:
                    stream_active.clear()

            def run_advisor() -> dict[str, Any]:
                try:
                    return generate_advice(
                        raw_review,
                        classification,
                        retrieved_sop,
                        intent_result["order_data"],
                        agent_steps,
                        on_draft_chunk=queue_draft_chunk,
                    )
                finally:
                    if stream_active.is_set():
                        try:
                            loop.call_soon_threadsafe(
                                draft_queue.put_nowait,
                                None,
                            )
                        except RuntimeError:
                            stream_active.clear()

            advisor_task = asyncio.create_task(
                asyncio.to_thread(run_advisor)
            )
            phase_started_at = perf_counter()
            try:
                while True:
                    draft_chunk = await draft_queue.get()
                    if draft_chunk is None:
                        break
                    text, reset = draft_chunk
                    yield _sse_event(
                        "draft_chunk",
                        {"text": text, "reset": reset},
                    )
                advice = await advisor_task
            except asyncio.CancelledError:
                stream_active.clear()
                advisor_task.cancel()
                raise
            finally:
                stream_active.clear()
                timings["advisor"] = (
                    perf_counter() - phase_started_at
                ) * 1000

            elapsed_ms = (perf_counter() - started_at) * 1000
            response_data = {
                "log_id": log_id,
                "raw_review": raw_review,
                "category": detected_category,
                "issue_summary": issue_summary,
                "urgency_level": urgency_level,
                "retrieved_sop": retrieved_sop,
                "proposed_solution": advice["action_plan"],
                "response_draft": advice["response_draft"],
                "agent_steps": advice["agent_steps"],
                "safety_warning": None,
                "is_cached": False,
                "execution_time_ms": elapsed_ms,
            }
            response = AnalyzeResponse.model_validate(response_data)
            background_tasks.add_task(
                _save_cached_analysis_safely,
                raw_review,
                response_data,
                response.execution_time_ms,
            )
            background_tasks.add_task(
                _write_audit_log_safely,
                response,
            )
            logger.bind(
                agent_name="analyze_api",
                execution_time_ms=response.execution_time_ms,
            ).info("Phân tích phản hồi hoàn tất qua SSE.")
            yield _sse_event(
                "complete",
                response.model_dump(mode="json"),
            )
        except Exception as error:
            logger.bind(
                agent_name="analyze_api",
                execution_time_ms=(perf_counter() - started_at) * 1000,
            ).opt(exception=error).error("Phân tích streaming thất bại.")
            yield _sse_event("error", {"detail": str(error)})
        finally:
            _log_latency_profile(
                timings,
                total_ms=(perf_counter() - started_at) * 1000,
                endpoint="/api/v1/analyze/stream",
            )

    return StreamingResponse(
        stream_events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
        background=background_tasks,
    )
