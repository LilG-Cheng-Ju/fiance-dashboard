"""Structured logging configuration, correlation ID context, and secret redaction."""

import logging
from typing import TextIO

from fastapi_core.observability.logging import (
    DEFAULT_REDACTION_REPLACEMENT,
    get_request_id,
    request_id_ctx,
)
from fastapi_core.observability.logging import (
    SecretRedactionFilter as _CoreSecretRedactionFilter,
)
from fastapi_core.observability.logging import (
    configure_logging as _core_configure_logging,
)
from fastapi_core.observability.logging import (
    redact_secrets as _core_redact_secrets,
)

DEFAULT_TOKEN_PREFIXES: tuple[str, ...] = (
    "fd_pat_",
    "fd_oat_",
    "fd_ort_",
    "fd_ocs_",
    "fd_ocd_",
)


def redact_secrets(
    text: str,
    *,
    token_prefixes: tuple[str, ...] = DEFAULT_TOKEN_PREFIXES,
    replacement: str = DEFAULT_REDACTION_REPLACEMENT,
) -> str:
    """Redact bearer credentials, PAT/OAuth tokens, and token query parameters."""
    return _core_redact_secrets(
        text,
        token_prefixes=token_prefixes,
        replacement=replacement,
    )


class SecretRedactionFilter(_CoreSecretRedactionFilter):
    """Mask accidental credentials in log messages, formatted args, and tracebacks."""

    def __init__(
        self,
        *,
        token_prefixes: tuple[str, ...] = DEFAULT_TOKEN_PREFIXES,
        replacement: str = DEFAULT_REDACTION_REPLACEMENT,
    ) -> None:
        super().__init__(
            token_prefixes=token_prefixes,
            replacement=replacement,
        )


def configure_logging(
    is_dev: bool = False,
    *,
    level: int = logging.INFO,
    stream: TextIO | None = None,
    token_prefixes: tuple[str, ...] = DEFAULT_TOKEN_PREFIXES,
) -> None:
    """Configure root logging via fastapi-core with Growpilot secret redaction."""
    _core_configure_logging(
        is_dev,
        level=level,
        stream=stream,
        redact_secrets=True,
        token_prefixes=token_prefixes,
    )


__all__ = [
    "DEFAULT_TOKEN_PREFIXES",
    "SecretRedactionFilter",
    "configure_logging",
    "get_request_id",
    "redact_secrets",
    "request_id_ctx",
]
