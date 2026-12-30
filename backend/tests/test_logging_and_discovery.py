"""Tests for structured logging secret redaction and public discovery endpoints."""

import io
import json
import logging

import pytest
from fastapi.testclient import TestClient

from main import app
from src.config.settings import Settings, get_settings
from src.core.logging import (
    DEFAULT_TOKEN_PREFIXES,
    SecretRedactionFilter,
    configure_logging,
    redact_secrets,
)

_SAMPLE_SECRETS = (
    "Bearer super-secret-jwt-value",
    "fd_pat_secret_pat_12345",
    "fd_oat_secret_oat_12345",
    "fd_ort_secret_ort_12345",
    "fd_ocs_secret_ocs_12345",
    "fd_ocd_secret_ocd_12345",
    "https://img.logo.dev/example.com?token=pk_query_secret&size=64",
    "https://img.logo.dev/example.com?size=64&token=pk_amp_secret",
)
_FORBIDDEN_SUBSTRINGS = (
    "super-secret-jwt-value",
    "secret_pat_12345",
    "secret_oat_12345",
    "secret_ort_12345",
    "secret_ocs_12345",
    "secret_ocd_12345",
    "pk_query_secret",
    "pk_amp_secret",
)


def test_redact_secrets_masks_all_prefixes_bearer_and_query_tokens() -> None:
    assert DEFAULT_TOKEN_PREFIXES == (
        "fd_pat_",
        "fd_oat_",
        "fd_ort_",
        "fd_ocs_",
        "fd_ocd_",
    )
    raw = " | ".join(_SAMPLE_SECRETS)
    redacted = redact_secrets(raw)
    for forbidden in _FORBIDDEN_SUBSTRINGS:
        assert forbidden not in redacted
    for prefix in DEFAULT_TOKEN_PREFIXES:
        assert f"{prefix}[REDACTED]" in redacted
    assert "Bearer [REDACTED]" in redacted
    assert "?token=[REDACTED]&size=64" in redacted
    assert "&token=[REDACTED]" in redacted


def test_secret_redaction_filter_masks_messages_and_exc_info_tracebacks() -> None:
    redactor = SecretRedactionFilter()
    try:
        raise RuntimeError(
            "upstream failed auth=Bearer leak-bearer-999 "
            "pat=fd_pat_leak999 oat=fd_oat_leak999 ort=fd_ort_leak999 "
            "ocs=fd_ocs_leak999 ocd=fd_ocd_leak999 "
            "url=https://img.logo.dev/a.com?token=pk_tb_secret"
        )
    except RuntimeError as exc:
        record = logging.LogRecord(
            "test.redactor",
            logging.ERROR,
            __file__,
            1,
            "request failed with %s and %s",
            ("Bearer msg-secret-1", "fd_pat_msg_secret_2"),
            (type(exc), exc, exc.__traceback__),
        )

    assert redactor.filter(record) is True
    rendered_msg = record.getMessage()
    assert "msg-secret-1" not in rendered_msg
    assert "fd_pat_msg_secret_2" not in rendered_msg
    assert "Bearer [REDACTED]" in rendered_msg
    assert "fd_pat_[REDACTED]" in rendered_msg

    assert record.exc_text is not None
    for secret in (
        "leak-bearer-999",
        "fd_pat_leak999",
        "fd_oat_leak999",
        "fd_ort_leak999",
        "fd_ocs_leak999",
        "fd_ocd_leak999",
        "pk_tb_secret",
    ):
        assert secret not in record.exc_text
    assert "fd_pat_[REDACTED]" in record.exc_text
    assert "fd_ocd_[REDACTED]" in record.exc_text
    assert "?token=[REDACTED]" in record.exc_text


@pytest.mark.parametrize("is_dev", [False, True])
def test_configure_logging_redacts_messages_and_tracebacks_in_json_and_dev_modes(
    is_dev: bool,
) -> None:
    root = logging.getLogger()
    saved_handlers = list(root.handlers)
    saved_level = root.level
    buf = io.StringIO()
    try:
        configure_logging(is_dev, stream=buf)
        logger = logging.getLogger("test.configure_logging")
        try:
            raise ValueError(
                "boom Bearer tb-bearer-777 fd_pat_tb777 fd_oat_tb777 "
                "fd_ort_tb777 fd_ocs_tb777 fd_ocd_tb777 "
                "https://img.logo.dev/x.com?token=pk_tb777"
            )
        except ValueError:
            logger.exception(
                "handled error auth=%s pat=%s url=%s",
                "Bearer msg-bearer-888",
                "fd_oat_msg888",
                "https://img.logo.dev/y.com?token=pk_msg888",
            )

        output = buf.getvalue()
        for secret in (
            "tb-bearer-777",
            "fd_pat_tb777",
            "fd_oat_tb777",
            "fd_ort_tb777",
            "fd_ocs_tb777",
            "fd_ocd_tb777",
            "pk_tb777",
            "msg-bearer-888",
            "fd_oat_msg888",
            "pk_msg888",
        ):
            assert secret not in output

        if not is_dev:
            payload = json.loads(output.strip())
            assert payload["severity"] == "ERROR"
            assert "Bearer [REDACTED]" in payload["message"]
            assert "fd_oat_[REDACTED]" in payload["message"]
            assert "?token=[REDACTED]" in payload["message"]
            assert "exception" in payload
            assert "fd_pat_[REDACTED]" in payload["exception"]
            assert "fd_ocs_[REDACTED]" in payload["exception"]
            assert "fd_ocd_[REDACTED]" in payload["exception"]
            assert "?token=[REDACTED]" in payload["exception"]
        else:
            assert "Bearer [REDACTED]" in output
            assert "fd_pat_[REDACTED]" in output
            assert "fd_ocd_[REDACTED]" in output
            assert "?token=[REDACTED]" in output
    finally:
        root.handlers = saved_handlers
        root.setLevel(saved_level)


def test_gpt_openapi_and_llms_discovery_endpoints(client: TestClient) -> None:
    gpt_resp = client.get(
        "/gpt-openapi.json",
        headers={"X-Forwarded-Proto": "https"},
    )
    assert gpt_resp.status_code == 200
    spec = gpt_resp.json()
    assert spec["servers"] == [{"url": "https://testserver"}]
    assert spec["security"] == [{"HTTPBearer": []}]
    bearer_scheme = spec["components"]["securitySchemes"]["HTTPBearer"]
    assert bearer_scheme == {
        "type": "http",
        "scheme": "bearer",
        "description": (
            "Growpilot OAuth 2.1 access token (fd_oat_...) "
            "or Personal API Token (fd_pat_...)"
        ),
    }

    paths = spec["paths"]
    assert "/api/assets/" in paths
    assert "/api/users/me" in paths
    assert "/api/transactions" in paths
    assert "/api/snapshots" in paths
    assert "/api/market/stock/{ticker}" in paths
    for excluded in (
        "/api/tokens",
        "/api/admin",
        "/api/oauth/authorize",
        "/api/friend-codes/redeem",
        "/api/snapshots/capture-all",
        "/api/users",
        "/api/users/{uid}/role",
        "/api/users/{uid}/status",
        "/api/users/me/mark-prompt-seen",
    ):
        assert excluded not in paths

    seen_op_ids: set[str] = set()
    for path_item in paths.values():
        for method, op in path_item.items():
            if method.lower() not in {"get", "post", "patch", "put", "delete"}:
                continue
            op_id = op["operationId"]
            assert len(op_id) <= 64
            assert "_api_" not in op_id
            assert op_id not in seen_op_ids
            seen_op_ids.add(op_id)
            assert op["security"] == [{"HTTPBearer": []}]

    assert 1 <= len(seen_op_ids) <= 30
    schemas_dict = spec["components"]["schemas"]
    assert "ApiTokenCreate" not in schemas_dict
    assert "FriendCodeCreate" not in schemas_dict
    assert "UserStatusUpdate" not in schemas_dict

    llms_resp = client.get("/llms.txt", headers={"X-Forwarded-Proto": "https"})
    assert llms_resp.status_code == 200
    assert llms_resp.headers["content-type"].startswith("text/plain")
    assert "https://testserver/mcp" in llms_resp.text
    assert "https://testserver/gpt-openapi.json" in llms_resp.text
    assert "fd_pat_" in llms_resp.text


def test_discovery_endpoints_prefer_configured_public_base_url(
    client: TestClient,
) -> None:
    custom_settings = Settings(
        app_env="PROD",
        public_base_url="https://finance.example.com/",
        rate_limit_enabled=False,
    )
    app.dependency_overrides[get_settings] = lambda: custom_settings
    try:
        gpt_resp = client.get("/gpt-openapi.json")
        assert gpt_resp.status_code == 200
        assert gpt_resp.json()["servers"] == [
            {"url": "https://finance.example.com"}
        ]

        llms_resp = client.get("/llms.txt")
        assert llms_resp.status_code == 200
        assert "https://finance.example.com/mcp" in llms_resp.text
        assert "https://finance.example.com/gpt-openapi.json" in llms_resp.text
    finally:
        app.dependency_overrides.pop(get_settings, None)
