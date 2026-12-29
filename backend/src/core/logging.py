"""Structured logging configuration, correlation ID context, and secret redaction."""

import logging
import re

from fastapi_core.observability.logging import (
    configure_logging as _core_configure_logging,
)
from fastapi_core.observability.logging import (
    get_request_id,
    request_id_ctx,
)

_BEARER_RE = re.compile(r"(Bearer\s+)[A-Za-z0-9._~+/=-]+", re.IGNORECASE)
_TOKEN_PREFIX_RE = re.compile(r"\b(fd_(?:pat|oat|ort|ocs|ocd)_)[A-Za-z0-9_-]+")
_TOKEN_QUERY_RE = re.compile(r"([?&]token=)[^&\s\"']+", re.IGNORECASE)


def redact_secrets(text: str) -> str:
    """Redact bearer credentials, PAT/OAuth tokens, and token query parameters."""
    masked = _BEARER_RE.sub(r"\1[REDACTED]", text)
    masked = _TOKEN_PREFIX_RE.sub(r"\1[REDACTED]", masked)
    return _TOKEN_QUERY_RE.sub(r"\1[REDACTED]", masked)


class SecretRedactionFilter(logging.Filter):
    """Mask accidental credentials in log messages and formatted arguments."""

    def filter(self, record: logging.LogRecord) -> bool:
        rendered = record.getMessage()
        sanitized = redact_secrets(rendered)
        if sanitized != rendered:
            record.msg = sanitized
            record.args = ()
        return True


def configure_logging(is_dev: bool) -> None:
    """Configure root logging via fastapi-core and attach secret redaction."""
    _core_configure_logging(is_dev)
    root = logging.getLogger()
    for handler in root.handlers:
        if not any(isinstance(f, SecretRedactionFilter) for f in handler.filters):
            handler.addFilter(SecretRedactionFilter())


__all__ = [
    "SecretRedactionFilter",
    "configure_logging",
    "get_request_id",
    "redact_secrets",
    "request_id_ctx",
]
