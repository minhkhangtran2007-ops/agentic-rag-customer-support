"""Cấu hình Loguru xuất log JSON có cấu trúc."""

import json
import sys
from typing import Any

from loguru import logger


def _json_sink(message: Any) -> None:
    record = message.record
    log_entry = {
        "timestamp": record["time"].isoformat(),
        "level": record["level"].name,
        "agent_name": record["extra"].get("agent_name", "backend"),
        "execution_time_ms": record["extra"].get("execution_time_ms"),
        "message": record["message"],
    }
    if record["exception"] is not None:
        log_entry["exception"] = str(record["exception"].value)
    sys.stdout.write(json.dumps(log_entry, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def configure_logging() -> None:
    """Thay sink mặc định bằng một JSON sink duy nhất trên stdout."""
    logger.remove()
    logger.add(
        _json_sink,
        level="INFO",
        backtrace=False,
        diagnose=False,
        colorize=False,
    )
