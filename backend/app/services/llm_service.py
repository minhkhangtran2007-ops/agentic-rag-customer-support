"""Định tuyến yêu cầu LLM qua Groq Cloud."""

import json
import re
from threading import Lock
from typing import Any, Callable

from groq import APITimeoutError, Groq, RateLimitError
from loguru import logger

try:
    from app.core.config import settings
except ModuleNotFoundError as error:
    if error.name != "app":
        raise
    from backend.app.core.config import settings


GROQ_TIMEOUT_SECONDS = 15.0
CANDIDATE_MODELS = [
    "openai/gpt-oss-20b",
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
]
_groq_client: Groq | None = None
_groq_client_lock = Lock()


def get_groq_client() -> Groq:
    """Khởi tạo Groq client một lần và dùng chung giữa các request."""
    global _groq_client
    if _groq_client is None:
        with _groq_client_lock:
            if _groq_client is None:
                if not settings.GROQ_API_KEY:
                    raise ValueError("GROQ_API_KEY chưa được cấu hình.")
                _groq_client = Groq(
                    api_key=settings.GROQ_API_KEY,
                    timeout=GROQ_TIMEOUT_SECONDS,
                    max_retries=0,
                )
    return _groq_client


def _validate_model_options(
    model_name: str | None,
    model_role: str | None,
) -> None:
    """Kiểm tra tham số tương thích cũ; thứ tự model ứng viên vẫn được giữ cố định."""
    if model_name is not None and model_name != CANDIDATE_MODELS[0]:
        raise ValueError(
            "Model Groq chính được cố định là "
            f"{CANDIDATE_MODELS[0]}."
        )
    if model_role is not None and model_role not in {"classifier", "advisor"}:
        raise ValueError(f"Vai trò model Groq không được hỗ trợ: {model_role}")


def clean_json_string(text: str) -> str:
    """Loại bỏ Markdown và trích xuất JSON object ngoài cùng từ phản hồi."""
    cleaned = re.sub(r"```(?:json)?", "", text, flags=re.IGNORECASE).strip()
    match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
    return match.group(0) if match else cleaned


class _SuggestedReplyStreamer:
    """Giải mã và phát từng phần response_draft ngay khi dữ liệu JSON đến."""

    def __init__(self, callback: Callable[[str, bool], None]) -> None:
        self._callback = callback
        self._buffer = ""
        self._value_start: int | None = None
        self._emitted = ""

    @property
    def emitted(self) -> bool:
        return bool(self._emitted)

    def feed(self, chunk: str) -> None:
        self._buffer += chunk
        if self._value_start is None:
            match = re.search(
                r'"(?:response_draft|suggested_reply)"\s*:\s*"',
                self._buffer,
            )
            if match is None:
                return
            self._value_start = match.end()

        raw_value = self._buffer[self._value_start :]
        value_end = self._find_closing_quote(raw_value)
        if value_end is not None:
            raw_value = raw_value[:value_end]

        try:
            decoded_value = json.loads(f'"{raw_value}"')
        except json.JSONDecodeError:
            return
        if not isinstance(decoded_value, str):
            return

        if decoded_value.startswith(self._emitted):
            new_text = decoded_value[len(self._emitted) :]
            if new_text:
                self._callback(new_text, False)
        else:
            self._callback(decoded_value, True)
        self._emitted = decoded_value

    @staticmethod
    def _find_closing_quote(value: str) -> int | None:
        escaped = False
        for index, character in enumerate(value):
            if escaped:
                escaped = False
            elif character == "\\":
                escaped = True
            elif character == '"':
                return index
        return None


def _call_groq_model(
    client: Groq,
    messages: list[dict[str, str]],
    max_tokens: int | None = None,
    temperature: float = 0.2,
    candidate_models: list[str] | None = None,
) -> str:
    completion = _create_groq_completion_with_fallback(
        client,
        {
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "response_format": {"type": "json_object"},
        },
        candidate_models=candidate_models,
    )
    content = completion.choices[0].message.content
    if not isinstance(content, str) or not content.strip():
        raise ValueError("Groq không trả về nội dung văn bản.")
    return content.strip()


def _call_groq_model_stream(
    client: Groq,
    messages: list[dict[str, str]],
    max_tokens: int | None,
    temperature: float,
    stream_callback: Callable[[str, bool], None],
    candidate_models: list[str] | None = None,
) -> str:
    completion_params = {
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
        "stream": True,
    }
    last_error: Exception | None = None
    for model_name in candidate_models or CANDIDATE_MODELS:
        reply_streamer = _SuggestedReplyStreamer(stream_callback)
        try:
            stream = _create_completion_for_model(
                client,
                model_name,
                completion_params,
            )
            content_parts = []
            for event in stream:
                choices = getattr(event, "choices", [])
                if not choices:
                    continue
                delta = getattr(choices[0], "delta", None)
                content = getattr(delta, "content", None)
                if isinstance(content, str):
                    content_parts.append(content)
                    reply_streamer.feed(content)
            content = "".join(content_parts).strip()
            if not content:
                raise ValueError("Groq không trả về nội dung văn bản.")
            return content
        except Exception as error:
            print(
                f"WARNING: Groq streaming model {model_name} failed "
                f"({error}); trying the next candidate.",
                flush=True,
            )
            if reply_streamer.emitted:
                stream_callback("", True)
            last_error = error

    if last_error is not None:
        raise last_error
    raise RuntimeError("Không có model Groq trong danh sách candidate.")


def _create_completion_for_model(
    client: Groq,
    model_name: str,
    completion_params: dict[str, Any],
) -> Any:
    create = client.chat.completions.create
    params = dict(completion_params)
    if not model_name.startswith("openai/gpt-oss-"):
        return create(model=model_name, **params)

    params["reasoning_effort"] = "low"
    try:
        return create(model=model_name, **params)
    except TypeError as error:
        if "reasoning_effort" not in str(error):
            raise

        logger.bind(agent_name="llm_service").warning(
            "Groq SDK không nhận reasoning_effort trực tiếp; thử extra_body."
        )
        params.pop("reasoning_effort")
        params["extra_body"] = {"reasoning_effort": "low"}
        try:
            return create(model=model_name, **params)
        except TypeError as extra_body_error:
            if "extra_body" not in str(extra_body_error):
                raise

            logger.bind(agent_name="llm_service").warning(
                "Groq SDK không hỗ trợ truyền reasoning_effort; "
                "tiếp tục không có tham số này."
            )
            params.pop("extra_body")
            return create(model=model_name, **params)


def _create_groq_completion_with_fallback(
    client: Groq,
    completion_params: dict[str, Any],
    candidate_models: list[str] | None = None,
) -> Any:
    last_error: Exception | None = None
    for model_name in candidate_models or CANDIDATE_MODELS:
        try:
            return _create_completion_for_model(
                client,
                model_name,
                completion_params,
            )
        except Exception as error:
            error_message = str(error).lower()
            response = getattr(error, "response", None)
            status_code = getattr(error, "status_code", None)
            if status_code is None:
                status_code = getattr(response, "status_code", None)
            is_tool_use_failed = (
                completion_params.get("tools")
                and "tool_use_failed" in error_message
                and (status_code == 400 or "400" in error_message)
            )
            next_step = (
                "using the regex tool fallback."
                if is_tool_use_failed
                else "trying the next candidate."
            )
            print(
                f"WARNING: Groq model {model_name} failed ({error}); "
                f"{next_step}",
                flush=True,
            )
            if is_tool_use_failed:
                raise
            last_error = error

    if last_error is not None:
        raise last_error
    raise RuntimeError("Không có model Groq trong danh sách candidate.")


def call_groq_json(
    prompt: str,
    system_prompt: str,
    *,
    model_name: str | None = None,
    model_role: str | None = None,
    max_tokens: int | None = None,
    temperature: float = 0.2,
    retry_model: str | None = None,
    stream_callback: Callable[[str, bool], None] | None = None,
) -> str:
    """Gọi Groq theo thứ tự candidate hoặc một model cụ thể để thử lại."""
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": prompt},
    ]
    _validate_model_options(model_name, model_role)
    if retry_model is not None and retry_model not in CANDIDATE_MODELS:
        raise ValueError(
            f"Model thử lại không nằm trong danh sách candidate: {retry_model}"
        )
    client = get_groq_client()

    candidate_models = [retry_model] if retry_model else None
    if stream_callback is not None:
        return _call_groq_model_stream(
            client,
            messages,
            max_tokens,
            temperature,
            stream_callback,
            candidate_models=candidate_models,
        )
    return _call_groq_model(
        client,
        messages,
        max_tokens,
        temperature,
        candidate_models=candidate_models,
    )


def call_groq_tool_calls(
    prompt: str,
    system_prompt: str,
    tools: list[dict[str, Any]],
    tool_handler: Callable[[str, dict[str, Any]], dict[str, Any]],
    *,
    model_name: str | None = None,
    model_role: str = "advisor",
    max_tokens: int | None = 500,
    temperature: float = 0.0,
) -> list[dict[str, Any]]:
    """Cho model tự chọn tool, thực thi tối đa ba lời gọi và trả kết quả."""
    tool_name: str | None = None
    tool_result: dict[str, Any] | None = None
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": prompt},
    ]
    _validate_model_options(model_name, model_role)
    client = get_groq_client()

    completion = _create_groq_completion_with_fallback(
        client,
        {
            "messages": messages,
            "tools": tools,
            "tool_choice": "auto",
            "temperature": temperature,
            "max_tokens": max_tokens,
        },
    )
    if not completion.choices:
        raise ValueError("Groq không trả về lựa chọn tool calling.")

    assistant_message = completion.choices[0].message
    tool_calls = assistant_message.tool_calls or []
    if not tool_calls:
        return []
    if len(tool_calls) > 3:
        raise ValueError("Groq yêu cầu quá số lần gọi tool cho phép.")

    results = []
    for tool_call in tool_calls:
        function = tool_call.function
        if not tool_call.id or not isinstance(function.name, str):
            raise ValueError("Groq trả về lời gọi tool không hợp lệ.")
        tool_name = function.name
        if not isinstance(function.arguments, str):
            raise ValueError("Tham số tool từ Groq phải là JSON dạng chuỗi.")
        arguments = json.loads(function.arguments)
        if not isinstance(arguments, dict):
            raise ValueError("Tham số tool phải là một object JSON.")
        if tool_name is None:
            raise ValueError("Groq không trả về tên tool.")
        tool_result = tool_handler(tool_name, arguments)
        if not isinstance(tool_result, dict):
            raise TypeError("Kết quả tool phải là một object.")
        results.append(
            {
                "tool_name": function.name,
                "arguments": arguments,
                "result": tool_result,
            }
        )
    return results


def call_llm(
    prompt: str,
    system_prompt: str = "",
    *,
    model_name: str | None = None,
    max_tokens: int | None = None,
    temperature: float = 0.2,
    model_role: str | None = None,
) -> str:
    """Gọi LLM qua Groq Cloud; không phụ thuộc Ollama trên localhost."""
    messages = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    messages.append({"role": "user", "content": prompt})

    try:
        _validate_model_options(model_name, model_role)
        client = get_groq_client()
        return _call_groq_model(
            client,
            messages,
            max_tokens,
            temperature,
        )
    except (APITimeoutError, TimeoutError, RateLimitError) as error:
        raise RuntimeError(
            "Groq Cloud không khả dụng do timeout hoặc giới hạn tốc độ."
        ) from error
