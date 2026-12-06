"""Structured logging configuration, correlation ID context, and secret redaction."""

import json
import logging
import re
import sys
from contextvars import ContextVar
from datetime import UTC, datetime

request_id_ctx: ContextVar[str] = ContextVar("request_id", default="-")

_BEARER_RE = re.compile(r"(Bearer\s+)[A-Za-z0-9._~+/=-]+", re.IGNORECASE)
_PAT_RE = re.compile(r"\bfd_pat_[A-Za-z0-9_-]+")
_TOKEN_QUERY_RE = re.compile(r"([?&]token=)[^&\s\"']+", re.IGNORECASE)


def redact_secrets(text: str) -> str:
    """Redact bearer tokens, Personal API Tokens, and token query parameters."""
    masked = _BEARER_RE.sub(r"\1[REDACTED]", text)
    masked = _PAT_RE.sub("fd_pat_[REDACTED]", masked)
    return _TOKEN_QUERY_RE.sub(r"\1[REDACTED]", masked)


def get_request_id() -> str:
    """Return the active HTTP request correlation ID, or '-' outside requests."""
    return request_id_ctx.get()


class _RequestIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = get_request_id()
        return True


class SecretRedactionFilter(logging.Filter):
    """Mask accidental credentials in log messages and formatted arguments."""

    def filter(self, record: logging.LogRecord) -> bool:
        rendered = record.getMessage()
        sanitized = redact_secrets(rendered)
        if sanitized != rendered:
            record.msg = sanitized
            record.args = ()
        return True


class _FinanceStreamHandler(logging.StreamHandler):
    """Tagged StreamHandler subclass so repeated app setups replace cleanly."""


class _JsonLogFormatter(logging.Formatter):
    """Single-line JSON formatter aligned with Google Cloud Logging severity fields."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, object] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=UTC).isoformat(),
            "severity": record.levelname,
            "logger": record.name,
            "message": redact_secrets(record.getMessage()),
            "request_id": getattr(record, "request_id", "-"),
        }
        if record.exc_info:
            payload["exception"] = redact_secrets(self.formatException(record.exc_info))
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(is_dev: bool) -> None:
    """Configure root logging cleanly without duplicating handlers across reloads."""
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    for existing in list(root.handlers):
        if isinstance(existing, _FinanceStreamHandler):
            root.removeHandler(existing)

    handler = _FinanceStreamHandler(sys.stdout)
    handler.addFilter(_RequestIdFilter())
    handler.addFilter(SecretRedactionFilter())
    if is_dev:
        handler.setFormatter(
            logging.Formatter(
                "%(asctime)s %(levelname)-7s [%(request_id)s] %(name)s: %(message)s"
            )
        )
    else:
        handler.setFormatter(_JsonLogFormatter())
    root.addHandler(handler)
