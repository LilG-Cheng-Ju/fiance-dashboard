"""Comprehensive OAuth 2.1, financial scope, security, CORS, and branding tests."""

from collections.abc import Generator
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from fastapi_core.oauth import compute_pkce_s256
from firebase_admin import auth as fb_auth
from firebase_admin.auth import InvalidIdTokenError
from pydantic import ValidationError
from sqlalchemy import Engine, create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from main import create_app
from src import models, schemas
from src.config.settings import Settings
from src.core.rate_limit import reset_rate_limiters
from src.database import Base, configure_sqlite_foreign_keys, get_db
from src.dependencies.auth import ALL_SCOPES
from src.services import market
from src.services.asset_service import AssetService
from src.services.user_service import UserService

PUBLIC_ORIGIN = "https://growpilot.example.com"
FRONTEND_ORIGIN = "https://app.growpilot.example.com"
CALLBACK_URI = "https://client.example.org/oauth/callback"
PKCE_VERIFIER = "a" * 64


def _build_client(
    settings: Settings,
    *,
    enter_lifespan: bool = True,
) -> tuple[TestClient, FastAPI, Session, Engine]:
    reset_rate_limiters()
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    configure_sqlite_foreign_keys(engine)
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = session_factory()

    def _override_get_db() -> Generator[Session, None, None]:
        yield session

    app = create_app(settings_override=settings)
    app.dependency_overrides[get_db] = _override_get_db
    client = TestClient(app)
    if enter_lifespan:
        client.__enter__()
    return client, app, session, engine


def _close_client(
    client: TestClient,
    session: Session,
    engine: Engine,
    *,
    entered_lifespan: bool = True,
) -> None:
    if entered_lifespan:
        client.__exit__(None, None, None)
    else:
        client.close()
    session.close()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    reset_rate_limiters()


def _prod_oauth_settings(**overrides: Any) -> Settings:
    defaults: dict[str, Any] = {
        "app_env": "PROD",
        "cors_origins": FRONTEND_ORIGIN,
        "public_base_url": PUBLIC_ORIGIN,
        "frontend_base_url": FRONTEND_ORIGIN,
        "rate_limit_enabled": False,
    }
    defaults.update(overrides)
    return Settings(**defaults)


def _complete_dcr_pkce_flow(
    client: TestClient,
    user_headers: dict[str, str],
    *,
    requested_scopes: list[str] | None = None,
    approved_scopes: list[str] | None = None,
    client_name: str = "Test AI Client",
    verifier: str = PKCE_VERIFIER,
    state: str = "state-xyz-123",
) -> tuple[str, dict[str, Any]]:
    """Run DCR -> /oauth/authorize -> consent -> /oauth/token and return tokens."""
    req_scopes = requested_scopes if requested_scopes is not None else list(ALL_SCOPES)
    app_scopes = approved_scopes if approved_scopes is not None else req_scopes

    reg_resp = client.post(
        "/oauth/register",
        json={
            "client_name": client_name,
            "redirect_uris": [CALLBACK_URI],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
            "scope": " ".join(req_scopes),
        },
    )
    assert reg_resp.status_code == 201, reg_resp.text
    reg_body = reg_resp.json()
    client_id: str = reg_body["client_id"]
    assert client_id.startswith("fd_cid_")

    challenge = compute_pkce_s256(verifier)
    auth_resp = client.get(
        "/oauth/authorize",
        params={
            "client_id": client_id,
            "redirect_uri": CALLBACK_URI,
            "response_type": "code",
            "scope": " ".join(req_scopes),
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "resource": f"{PUBLIC_ORIGIN}/mcp",
        },
        follow_redirects=False,
    )
    assert auth_resp.status_code == 302, auth_resp.text
    location = auth_resp.headers["location"]
    parsed_loc = urlsplit(location)
    assert f"{parsed_loc.scheme}://{parsed_loc.netloc}" == FRONTEND_ORIGIN
    assert parsed_loc.path == "/oauth/consent"
    request_id = parse_qs(parsed_loc.query)["request_id"][0]

    decision_resp = client.post(
        "/api/oauth/authorize/decision",
        headers=user_headers,
        json={
            "request_id": request_id,
            "decision": "approve",
            "approved_scopes": app_scopes,
        },
    )
    assert decision_resp.status_code == 200, decision_resp.text
    redirect_to = decision_resp.json()["redirect_to"]
    cb_query = parse_qs(urlsplit(redirect_to).query)
    assert cb_query["state"] == [state]
    assert cb_query["iss"] == [PUBLIC_ORIGIN]
    code = cb_query["code"][0]
    assert code.startswith("fd_ocd_")

    tok_resp = client.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "client_id": client_id,
            "code": code,
            "redirect_uri": CALLBACK_URI,
            "code_verifier": verifier,
            "resource": f"{PUBLIC_ORIGIN}/mcp",
        },
    )
    assert tok_resp.status_code == 200, tok_resp.text
    tokens: dict[str, Any] = tok_resp.json()
    assert tokens["access_token"].startswith("fd_oat_")
    assert tokens["refresh_token"].startswith("fd_ort_")
    assert tokens["token_type"] == "Bearer"
    return client_id, tokens


def test_settings_origin_validation_and_fail_closed_prod_oauth() -> None:
    # PROD requires https:// and forbids paths/query/userinfo.
    with pytest.raises(ValidationError):
        Settings(app_env="PROD", public_base_url="http://localhost:8000")
    with pytest.raises(ValidationError):
        Settings(app_env="PROD", frontend_base_url="http://localhost:4200")
    with pytest.raises(ValidationError):
        Settings(app_env="PROD", public_base_url="https://api.example.com/v1")
    with pytest.raises(ValidationError):
        Settings(app_env="PROD", frontend_base_url="https://app.example.com/sub")
    with pytest.raises(ValidationError):
        Settings(app_env="DEV", public_base_url="http://evil.example.com")
    with pytest.raises(ValidationError):
        Settings(app_env="DEV", frontend_base_url="http://evil.example.com")

    # DEV allows loopback HTTP and strips trailing slashes.
    dev_cfg = Settings(
        app_env="DEV",
        public_base_url="http://localhost:4200/",
        frontend_base_url="http://127.0.0.1:4200/",
    )
    assert dev_cfg.public_base_url == "http://localhost:4200"
    assert dev_cfg.frontend_base_url == "http://127.0.0.1:4200"

    # PROD without PUBLIC_BASE_URL fails closed (503) on OAuth discovery/authorize
    # and never leaks unverified Host header in /mcp WWW-Authenticate.
    client, _app, session, engine = _build_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        assert (
            client.get("/.well-known/oauth-protected-resource").status_code == 503
        )
        assert (
            client.get("/.well-known/oauth-protected-resource/mcp").status_code
            == 503
        )
        assert (
            client.get("/.well-known/oauth-authorization-server").status_code == 503
        )
        mcp_401 = client.post(
            "/mcp",
            headers={"Host": "evil-host.example"},
            json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
        )
        assert mcp_401.status_code == 401
        assert mcp_401.headers.get("www-authenticate") == "Bearer"
        assert "evil-host.example" not in mcp_401.headers.get(
            "www-authenticate", ""
        )

        mcp_401_bad_tok = client.post(
            "/mcp",
            headers={
                "Host": "evil-host.example",
                "Authorization": "Bearer fd_oat_nonexistent",
            },
            json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
        )
        assert mcp_401_bad_tok.status_code == 401
        assert (
            mcp_401_bad_tok.headers.get("www-authenticate")
            == 'Bearer error="invalid_token"'
        )
        assert "evil-host.example" not in mcp_401_bad_tok.headers.get(
            "www-authenticate", ""
        )
    finally:
        _close_client(client, session, engine)

    # DEV without PUBLIC_BASE_URL resolves origin from request + X-Forwarded-Proto.
    dev_client, _dev_app, dev_session, dev_engine = _build_client(
        Settings(app_env="DEV", rate_limit_enabled=False)
    )
    try:
        dev_mcp_401 = dev_client.post(
            "/mcp",
            headers={"X-Forwarded-Proto": "https"},
            json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
        )
        assert dev_mcp_401.status_code == 401
        assert (
            dev_mcp_401.headers.get("www-authenticate")
            == 'Bearer resource_metadata="https://testserver/.well-known/oauth-protected-resource/mcp"'
        )
    finally:
        _close_client(dev_client, dev_session, dev_engine)


def test_full_oauth21_dcr_pkce_consent_mcp_refresh_reuse_and_revoke(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _app, session, engine = _build_client(_prod_oauth_settings())
    try:
        monkeypatch.setattr(
            fb_auth,
            "verify_id_token",
            lambda tok: (
                {"uid": "uid-alice", "email": "alice@example.com"}
                if tok == "fb-alice"
                else (_ for _ in ()).throw(InvalidIdTokenError("bad"))
            ),
        )
        alice_fb = {"Authorization": "Bearer fb-alice"}

        # 1. Unauthorized POST /mcp returns RFC 9728 WWW-Authenticate challenge.
        unauth_no_tok = client.post(
            "/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"}
        )
        assert unauth_no_tok.status_code == 401
        expected_meta = (
            f"{PUBLIC_ORIGIN}/.well-known/oauth-protected-resource/mcp"
        )
        assert (
            unauth_no_tok.headers["www-authenticate"]
            == f'Bearer resource_metadata="{expected_meta}"'
        )

        unauth_bad_tok = client.post(
            "/mcp",
            headers={"Authorization": "Bearer fd_oat_nonexistent"},
            json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
        )
        assert unauth_bad_tok.status_code == 401
        assert (
            unauth_bad_tok.headers["www-authenticate"]
            == f'Bearer error="invalid_token", resource_metadata="{expected_meta}"'
        )

        # 2. RFC 9728 & RFC 8414 metadata discovery.
        prm = client.get("/.well-known/oauth-protected-resource/mcp")
        assert prm.status_code == 200
        prm_body = prm.json()
        assert prm_body["resource"] == f"{PUBLIC_ORIGIN}/mcp"
        assert prm_body["authorization_servers"] == [PUBLIC_ORIGIN]
        assert prm_body["scopes_supported"] == list(ALL_SCOPES)

        asm = client.get("/.well-known/oauth-authorization-server")
        assert asm.status_code == 200
        asm_body = asm.json()
        assert asm_body["issuer"] == PUBLIC_ORIGIN
        assert asm_body["authorization_endpoint"] == f"{PUBLIC_ORIGIN}/oauth/authorize"
        assert asm_body["token_endpoint"] == f"{PUBLIC_ORIGIN}/oauth/token"
        assert asm_body["registration_endpoint"] == f"{PUBLIC_ORIGIN}/oauth/register"
        assert asm_body["revocation_endpoint"] == f"{PUBLIC_ORIGIN}/oauth/revoke"
        assert asm_body["code_challenge_methods_supported"] == ["S256"]
        assert asm_body["scopes_supported"] == list(ALL_SCOPES)

        # 3. DCR + PKCE plain rejection + preview + deny flow.
        reg = client.post(
            "/oauth/register",
            json={
                "client_name": "Claude Desktop",
                "redirect_uris": [CALLBACK_URI],
                "token_endpoint_auth_method": "none",
            },
        )
        assert reg.status_code == 201
        client_id = reg.json()["client_id"]
        assert client_id.startswith("fd_cid_")

        plain_pkce = client.get(
            "/oauth/authorize",
            params={
                "client_id": client_id,
                "redirect_uri": CALLBACK_URI,
                "response_type": "code",
                "code_challenge": PKCE_VERIFIER,
                "code_challenge_method": "plain",
                "state": "st-plain",
            },
            follow_redirects=False,
        )
        assert plain_pkce.status_code == 302
        assert "error=invalid_request" in plain_pkce.headers["location"]

        # Valid authorize -> preview -> deny.
        auth_deny = client.get(
            "/oauth/authorize",
            params={
                "client_id": client_id,
                "redirect_uri": CALLBACK_URI,
                "response_type": "code",
                "scope": "assets:read assets:write",
                "state": "st-deny",
                "code_challenge": compute_pkce_s256(PKCE_VERIFIER),
                "code_challenge_method": "S256",
            },
            follow_redirects=False,
        )
        assert auth_deny.status_code == 302
        assert auth_deny.headers["cache-control"] == "no-store"
        deny_req_id = parse_qs(urlsplit(auth_deny.headers["location"]).query)[
            "request_id"
        ][0]

        preview_resp = client.get(
            "/api/oauth/authorize/preview",
            headers=alice_fb,
            params={"request_id": deny_req_id},
        )
        assert preview_resp.status_code == 200
        preview = preview_resp.json()
        assert preview["request_id"] == deny_req_id
        assert preview["client_id"] == client_id
        assert preview["client_name"] == "Claude Desktop"
        assert preview["redirect_uri"] == CALLBACK_URI
        assert preview["redirect_host"] == "client.example.org"
        assert preview["is_dynamic"] is True
        assert preview["requested_scopes"] == ["assets:read", "assets:write"]
        assert preview["available_scopes"] == list(ALL_SCOPES)

        # Approving zero scopes fails with 400.
        zero_scope = client.post(
            "/api/oauth/authorize/decision",
            headers=alice_fb,
            json={
                "request_id": deny_req_id,
                "decision": "approve",
                "approved_scopes": [],
            },
        )
        assert zero_scope.status_code == 400

        # Denying succeeds and marks ticket consumed (replay -> 410).
        deny_decision = client.post(
            "/api/oauth/authorize/decision",
            headers=alice_fb,
            json={
                "request_id": deny_req_id,
                "decision": "deny",
                "approved_scopes": [],
            },
        )
        assert deny_decision.status_code == 200
        assert "error=access_denied" in deny_decision.json()["redirect_to"]
        assert (
            client.get(
                "/api/oauth/authorize/preview",
                headers=alice_fb,
                params={"request_id": deny_req_id},
            ).status_code
            == 410
        )
        assert (
            client.get(
                "/api/oauth/authorize/preview",
                headers=alice_fb,
                params={"request_id": "nonexistent-request-id"},
            ).status_code
            == 404
        )

        # 4. Full approve + PKCE exchange + wrong verifier rejection + MCP call.
        auth_ok = client.get(
            "/oauth/authorize",
            params={
                "client_id": client_id,
                "redirect_uri": CALLBACK_URI,
                "response_type": "code",
                "scope": " ".join(ALL_SCOPES),
                "state": "st-ok",
                "code_challenge": compute_pkce_s256(PKCE_VERIFIER),
                "code_challenge_method": "S256",
                "resource": f"{PUBLIC_ORIGIN}/mcp",
            },
            follow_redirects=False,
        )
        ok_req_id = parse_qs(urlsplit(auth_ok.headers["location"]).query)[
            "request_id"
        ][0]
        approve_resp = client.post(
            "/api/oauth/authorize/decision",
            headers=alice_fb,
            json={
                "request_id": ok_req_id,
                "decision": "approve",
                "approved_scopes": list(ALL_SCOPES),
            },
        )
        assert approve_resp.status_code == 200
        code = parse_qs(urlsplit(approve_resp.json()["redirect_to"]).query)["code"][0]

        # Wrong PKCE verifier rejected (400 invalid_grant).
        bad_pkce = client.post(
            "/oauth/token",
            data={
                "grant_type": "authorization_code",
                "client_id": client_id,
                "code": code,
                "redirect_uri": CALLBACK_URI,
                "code_verifier": "b" * 64,
                "resource": f"{PUBLIC_ORIGIN}/mcp",
            },
        )
        assert bad_pkce.status_code == 400
        assert bad_pkce.json()["error"] == "invalid_grant"

        # Fresh code for valid exchange (previous failed attempt consumed the code).
        cid2, tok1 = _complete_dcr_pkce_flow(client, alice_fb)
        at1 = tok1["access_token"]
        rt1 = tok1["refresh_token"]
        oat_hdrs = {"Authorization": f"Bearer {at1}"}

        # POST /mcp works with OAuth access token and returns serverInfo.icons!
        init_resp = client.post(
            "/mcp",
            headers={
                **oat_hdrs,
                "Content-Type": "application/json",
                "Accept": "application/json, text/event-stream",
            },
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-03-26",
                    "capabilities": {},
                    "clientInfo": {"name": "pytest-oauth-mcp", "version": "1.0.0"},
                },
            },
        )
        assert init_resp.status_code == 200, init_resp.text
        server_info = init_resp.json()["result"]["serverInfo"]
        assert server_info["name"] == "finance-dashboard"
        assert server_info["title"] == "Growpilot"
        icon_srcs = [icon["src"] for icon in server_info["icons"]]
        assert f"{PUBLIC_ORIGIN}/icon-192.png" in icon_srcs
        assert f"{PUBLIC_ORIGIN}/apple-touch-icon.png" in icon_srcs
        assert f"{PUBLIC_ORIGIN}/favicon.svg" in icon_srcs

        # 5. Refresh Token Rotation + Reuse Detection!
        ref_resp = client.post(
            "/oauth/token",
            data={
                "grant_type": "refresh_token",
                "client_id": cid2,
                "refresh_token": rt1,
                "resource": f"{PUBLIC_ORIGIN}/mcp",
            },
        )
        assert ref_resp.status_code == 200, ref_resp.text
        tok2 = ref_resp.json()
        at2 = tok2["access_token"]
        rt2 = tok2["refresh_token"]
        assert at2 != at1 and at2.startswith("fd_oat_")
        assert rt2 != rt1 and rt2.startswith("fd_ort_")

        # New access token works.
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {at2}"}
            ).status_code
            == 200
        )

        # Replaying old rotated refresh token rt1 triggers reuse detection and
        # revokes the entire grant (invalidating both at2 and rt2)!
        reuse_resp = client.post(
            "/oauth/token",
            data={
                "grant_type": "refresh_token",
                "client_id": cid2,
                "refresh_token": rt1,
                "resource": f"{PUBLIC_ORIGIN}/mcp",
            },
        )
        assert reuse_resp.status_code == 400
        assert reuse_resp.json()["error"] == "invalid_grant"

        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {at2}"}
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/oauth/token",
                data={
                    "grant_type": "refresh_token",
                    "client_id": cid2,
                    "refresh_token": rt2,
                },
            ).status_code
            == 400
        )

        # 6. RFC 7009 Revocation.
        cid3, tok3 = _complete_dcr_pkce_flow(client, alice_fb)
        at3 = tok3["access_token"]
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {at3}"}
            ).status_code
            == 200
        )
        revoke_resp = client.post(
            "/oauth/revoke",
            data={"client_id": cid3, "token": at3},
        )
        assert revoke_resp.status_code == 200
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {at3}"}
            ).status_code
            == 401
        )
    finally:
        _close_client(client, session, engine)


def test_five_financial_scopes_isolation_for_oauth_tokens(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _app, session, engine = _build_client(_prod_oauth_settings())
    try:
        monkeypatch.setattr(
            fb_auth,
            "verify_id_token",
            lambda tok: (
                {"uid": "uid-scope", "email": "scope@example.com"}
                if tok == "fb-scope"
                else (_ for _ in ()).throw(InvalidIdTokenError("bad"))
            ),
        )
        fb_hdrs = {"Authorization": "Bearer fb-scope"}

        # Seed one asset via Firebase.
        created = client.post(
            "/api/assets/",
            headers=fb_hdrs,
            json={
                "name": "Checking",
                "asset_type": "CASH",
                "currency": "TWD",
                "initial_quantity": 5000.0,
                "initial_total_cost": 5000.0,
            },
        )
        assert created.status_code == 201
        asset_id = created.json()["id"]

        # Read-only assets OAuth grant.
        _cid, ro_tok = _complete_dcr_pkce_flow(
            client,
            fb_hdrs,
            requested_scopes=list(ALL_SCOPES),
            approved_scopes=["assets:read"],
        )
        ro_hdrs = {"Authorization": f"Bearer {ro_tok['access_token']}"}

        assert client.get("/api/assets/", headers=ro_hdrs).status_code == 200
        assert client.get("/api/users/me", headers=ro_hdrs).status_code == 200
        assert (
            client.post(
                "/api/assets/",
                headers=ro_hdrs,
                json={
                    "name": "Denied",
                    "asset_type": "CASH",
                    "currency": "TWD",
                },
            ).status_code
            == 403
        )
        assert (
            client.patch(
                f"/api/assets/{asset_id}", headers=ro_hdrs, json={"name": "Nope"}
            ).status_code
            == 403
        )
        assert (
            client.delete(f"/api/assets/{asset_id}", headers=ro_hdrs).status_code
            == 403
        )
        assert (
            client.get(
                f"/api/assets/{asset_id}/transactions", headers=ro_hdrs
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/transactions",
                headers=ro_hdrs,
                json={
                    "asset_id": asset_id,
                    "transaction_type": "DEPOSIT",
                    "amount": 100.0,
                    "quantity_change": 100.0,
                },
            ).status_code
            == 403
        )
        assert client.get("/api/snapshots", headers=ro_hdrs).status_code == 403

        # MCP write tool with read-only OAuth token -> JSON-RPC -32003.
        mcp_denied = client.post(
            "/mcp",
            headers={
                **ro_hdrs,
                "Content-Type": "application/json",
                "Accept": "application/json, text/event-stream",
            },
            json={
                "jsonrpc": "2.0",
                "id": 99,
                "method": "tools/call",
                "params": {
                    "name": "create_asset",
                    "arguments": {
                        "name": "Blocked",
                        "asset_type": "CASH",
                        "currency": "TWD",
                    },
                },
            },
        )
        assert mcp_denied.status_code == 200
        assert mcp_denied.json()["error"]["code"] == -32003

        # Transactions + Snapshots OAuth grant (no assets:read/write).
        tx_scopes = ["transactions:read", "transactions:write", "snapshots:read"]
        _cid2, tx_tok = _complete_dcr_pkce_flow(
            client,
            fb_hdrs,
            requested_scopes=tx_scopes,
            approved_scopes=tx_scopes,
        )
        tx_hdrs = {"Authorization": f"Bearer {tx_tok['access_token']}"}
        assert client.get("/api/assets/", headers=tx_hdrs).status_code == 403
        assert (
            client.get(
                f"/api/assets/{asset_id}/transactions", headers=tx_hdrs
            ).status_code
            == 200
        )
        tx_add = client.post(
            "/api/transactions",
            headers=tx_hdrs,
            json={
                "asset_id": asset_id,
                "transaction_type": "DEPOSIT",
                "amount": 250.0,
                "quantity_change": 250.0,
            },
        )
        assert tx_add.status_code == 200
        tx_id = tx_add.json()["id"]
        assert (
            client.delete(
                f"/api/transactions/{tx_id}", headers=tx_hdrs
            ).status_code
            == 200
        )
        assert client.get("/api/snapshots", headers=tx_hdrs).status_code == 200

        # Assets write OAuth grant.
        _cid3, aw_tok = _complete_dcr_pkce_flow(
            client,
            fb_hdrs,
            requested_scopes=["assets:write"],
            approved_scopes=["assets:write"],
        )
        aw_hdrs = {"Authorization": f"Bearer {aw_tok['access_token']}"}
        assert (
            client.patch(
                f"/api/assets/{asset_id}", headers=aw_hdrs, json={"name": "Renamed"}
            ).status_code
            == 200
        )
        assert client.get("/api/assets/", headers=aw_hdrs).status_code == 403
        assert client.get("/api/snapshots", headers=aw_hdrs).status_code == 403
    finally:
        _close_client(client, session, engine)


def test_human_only_route_matrix_token_prefix_rejection_and_idor(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _app, session, engine = _build_client(_prod_oauth_settings())
    try:
        owner = models.User(
            uid="uid-owner", email="owner@example.com", role=models.UserRole.OWNER
        )
        victim = models.User(
            uid="uid-victim", email="victim@example.com", role=models.UserRole.USER
        )
        session.add_all([owner, victim])
        session.commit()

        fb_calls: list[str] = []

        def _verify_fb(tok: str) -> dict[str, str]:
            fb_calls.append(tok)
            if tok == "fb-owner":
                return {"uid": "uid-owner", "email": "owner@example.com"}
            if tok == "fb-victim":
                return {"uid": "uid-victim", "email": "victim@example.com"}
            raise InvalidIdTokenError("unknown")

        monkeypatch.setattr(fb_auth, "verify_id_token", _verify_fb)
        owner_fb = {"Authorization": "Bearer fb-owner"}
        victim_fb = {"Authorization": "Bearer fb-victim"}

        # Mint an OWNER PAT and an OWNER OAuth token (both full scopes).
        pat_resp = client.post(
            "/api/tokens", headers=owner_fb, json={"name": "Owner PAT"}
        )
        assert pat_resp.status_code == 201
        owner_pat = {"Authorization": f"Bearer {pat_resp.json()['plaintext_token']}"}

        _cid, owner_oauth_tok = _complete_dcr_pkce_flow(client, owner_fb)
        owner_oat = {"Authorization": f"Bearer {owner_oauth_tok['access_token']}"}
        owner_ort = {"Authorization": f"Bearer {owner_oauth_tok['refresh_token']}"}

        # 1. Non-PAT/OAT fd_* prefixes (including fd_ort_*) immediately return 401
        # without ever touching Firebase verify_id_token.
        fb_calls.clear()
        for bad_bearer in (
            owner_ort["Authorization"],
            "Bearer fd_ocd_fake_code",
            "Bearer fd_ocs_fake_secret",
            "Bearer fd_cid_fake_client",
            "Bearer fd_unknown_prefix_value",
        ):
            hdr = {"Authorization": bad_bearer}
            assert client.get("/api/assets/", headers=hdr).status_code == 401
            assert client.get("/api/users/me", headers=hdr).status_code == 401
            assert (
                client.post(
                    "/mcp",
                    headers=hdr,
                    json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
                ).status_code
                == 401
            )
        assert fb_calls == []

        # 2. EVERY human-only route blocks BOTH PAT and OAuth tokens (403),
        # even when issued to an OWNER account.
        human_only_calls: list[tuple[str, str, dict[str, Any] | None]] = [
            ("GET", "/api/tokens", None),
            ("POST", "/api/tokens", {"name": "Escalated"}),
            ("DELETE", "/api/tokens/some-id", None),
            ("GET", "/api/users", None),
            ("PATCH", "/api/users/uid-victim/role", {"role": "ADMIN"}),
            ("PATCH", "/api/users/uid-victim/status", {"is_active": False}),
            ("DELETE", "/api/users/uid-victim", None),
            ("POST", "/api/users/me/mark-prompt-seen", None),
            ("POST", "/api/friend-codes/redeem", {"code": "G-FRIEND-1234"}),
            ("GET", "/api/admin/friend-codes", None),
            ("POST", "/api/admin/friend-codes", {"count": 1}),
            ("GET", "/api/oauth/authorize/preview?request_id=req-1", None),
            (
                "POST",
                "/api/oauth/authorize/decision",
                {"request_id": "req-1", "decision": "deny", "approved_scopes": []},
            ),
            ("GET", "/api/oauth/grants", None),
            ("DELETE", "/api/oauth/grants/grant-1", None),
            ("GET", "/api/admin/oauth/clients", None),
            (
                "POST",
                "/api/admin/oauth/clients",
                {"client_name": "X", "redirect_uris": [CALLBACK_URI]},
            ),
            ("DELETE", "/api/admin/oauth/clients/fd_cid_x", None),
        ]
        for token_hdrs in (owner_pat, owner_oat):
            for method, path, body in human_only_calls:
                resp = client.request(method, path, headers=token_hdrs, json=body)
                assert resp.status_code == 403, (
                    method,
                    path,
                    resp.status_code,
                    resp.text,
                )

        # 3. Cross-user IDOR: victim's assets/transactions and grants are isolated.
        victim_asset = AssetService.create_asset(
            session,
            schemas.AssetCreate(
                name="Victim Vault",
                asset_type=models.AssetType.CASH,
                currency="TWD",
                initial_quantity=9000.0,
                initial_total_cost=9000.0,
            ),
            "uid-victim",
        )
        assert (
            client.patch(
                f"/api/assets/{victim_asset.id}",
                headers=owner_oat,
                json={"name": "Hijacked"},
            ).status_code
            == 404
        )
        assert (
            client.get(
                f"/api/assets/{victim_asset.id}/transactions",
                headers=owner_oat,
            ).status_code
            == 404
        )
        assert (
            client.post(
                "/api/transactions",
                headers=owner_oat,
                json={
                    "asset_id": victim_asset.id,
                    "transaction_type": "WITHDRAW",
                    "amount": -500.0,
                    "quantity_change": -500.0,
                },
            ).status_code
            == 404
        )

        # Grants listing & cross-user revocation isolation.
        grants_resp = client.get("/api/oauth/grants", headers=owner_fb)
        assert grants_resp.status_code == 200
        grants = grants_resp.json()
        assert len(grants) == 1
        grant_id = grants[0]["id"]

        assert (
            client.delete(
                f"/api/oauth/grants/{grant_id}", headers=victim_fb
            ).status_code
            == 404
        )
        assert (
            client.delete(
                f"/api/oauth/grants/{grant_id}", headers=owner_fb
            ).status_code
            == 204
        )
        # Revoked grant immediately rejects the access token.
        assert client.get("/api/assets/", headers=owner_oat).status_code == 401
    finally:
        _close_client(client, session, engine)


def test_admin_static_oauth_clients_and_sync_user_lifecycle(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _app, session, engine = _build_client(_prod_oauth_settings())
    try:
        owner = models.User(
            uid="uid-owner", email="owner@example.com", role=models.UserRole.OWNER
        )
        member = models.User(
            uid="uid-member", email="member@example.com", role=models.UserRole.USER
        )
        session.add_all([owner, member])
        session.commit()

        monkeypatch.setattr(
            fb_auth,
            "verify_id_token",
            lambda tok: (
                {"uid": "uid-owner", "email": "owner@example.com"}
                if tok == "fb-owner"
                else {"uid": "uid-member", "email": "member@example.com"}
                if tok == "fb-member"
                else (_ for _ in ()).throw(InvalidIdTokenError("bad"))
            ),
        )
        owner_fb = {"Authorization": "Bearer fb-owner"}
        member_fb = {"Authorization": "Bearer fb-member"}

        # Regular USER cannot manage admin static clients.
        assert (
            client.get("/api/admin/oauth/clients", headers=member_fb).status_code == 403
        )

        # OWNER creates static confidential OAuth client.
        create_resp = client.post(
            "/api/admin/oauth/clients",
            headers=owner_fb,
            json={
                "client_name": "Enterprise Connector",
                "redirect_uris": [CALLBACK_URI],
                "token_endpoint_auth_method": "client_secret_post",
                "scopes": ["assets:read", "snapshots:read"],
            },
        )
        assert create_resp.status_code == 201, create_resp.text
        created_client = create_resp.json()
        static_cid = created_client["client_id"]
        static_secret = created_client["client_secret"]
        assert static_cid.startswith("fd_cid_")
        assert static_secret.startswith("fd_ocs_")
        assert created_client["is_dynamic"] is False

        # Listing never exposes client_secret.
        listed = client.get("/api/admin/oauth/clients", headers=owner_fb)
        assert listed.status_code == 200
        assert len(listed.json()) == 1
        assert "client_secret" not in listed.json()[0]

        # Member authorizes the static client with PKCE + client_secret_post.
        auth_resp = client.get(
            "/oauth/authorize",
            params={
                "client_id": static_cid,
                "redirect_uri": CALLBACK_URI,
                "response_type": "code",
                "scope": "assets:read",
                "code_challenge": compute_pkce_s256(PKCE_VERIFIER),
                "code_challenge_method": "S256",
            },
            follow_redirects=False,
        )
        req_id = parse_qs(urlsplit(auth_resp.headers["location"]).query)[
            "request_id"
        ][0]
        dec = client.post(
            "/api/oauth/authorize/decision",
            headers=member_fb,
            json={
                "request_id": req_id,
                "decision": "approve",
                "approved_scopes": ["assets:read"],
            },
        )
        code = parse_qs(urlsplit(dec.json()["redirect_to"]).query)["code"][0]
        tok_resp = client.post(
            "/oauth/token",
            data={
                "grant_type": "authorization_code",
                "client_id": static_cid,
                "client_secret": static_secret,
                "code": code,
                "redirect_uri": CALLBACK_URI,
                "code_verifier": PKCE_VERIFIER,
            },
        )
        assert tok_resp.status_code == 200, tok_resp.text
        static_at = tok_resp.json()["access_token"]
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {static_at}"}
            ).status_code
            == 200
        )

        # Deactivating static client revokes its issued tokens immediately.
        del_client = client.delete(
            f"/api/admin/oauth/clients/{static_cid}", headers=owner_fb
        )
        assert del_client.status_code == 204
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {static_at}"}
            ).status_code
            == 401
        )

        # Sync user deactivation revokes all OAuth grants via
        # revoke_all_user_grants_sync.
        _dcr_cid, member_tok = _complete_dcr_pkce_flow(client, member_fb)
        member_at = member_tok["access_token"]
        member_rt = member_tok["refresh_token"]
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {member_at}"}
            ).status_code
            == 200
        )

        UserService.update_user(session, "uid-member", {"is_active": False})
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {member_at}"}
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/oauth/token",
                data={
                    "grant_type": "refresh_token",
                    "client_id": _dcr_cid,
                    "refresh_token": member_rt,
                },
            ).status_code
            == 400
        )

        # Sync user deletion cleans up all OAuth rows & nulls created_by_user_id
        # cleanly under SQLite PRAGMA foreign_keys=ON.
        assert UserService.delete_user(session, "uid-member") is True
        assert (
            session.scalars(
                select(models.OAuthGrant).where(
                    models.OAuthGrant.user_id == "uid-member"
                )
            ).all()
            == []
        )
        assert (
            session.scalars(
                select(models.OAuthAuthorizationCode).where(
                    models.OAuthAuthorizationCode.user_id == "uid-member"
                )
            ).all()
            == []
        )

        # Deleting owner who created static_cid nulls created_by_user_id
        # without FK error.
        assert UserService.delete_user(session, "uid-owner") is True
        refreshed_client = session.scalar(
            select(models.OAuthClient).where(models.OAuthClient.client_id == static_cid)
        )
        assert refreshed_client is not None
        assert refreshed_client.created_by_user_id is None
    finally:
        _close_client(client, session, engine)


def test_cors_boundaries_brand_icons_discovery_and_trusted_proxy_hops(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _app, session, engine = _build_client(
        _prod_oauth_settings(
            rate_limit_enabled=True,
            rate_limit_market_per_min=2,
            trusted_proxy_hops=1,
        )
    )
    try:
        foreign_origin = "https://third-party-ai.example"

        # 1. Public OAuth/MCP paths permit wildcard non-credentialed CORS.
        for path, method in (
            ("/mcp", "POST"),
            ("/.well-known/oauth-protected-resource", "GET"),
            ("/.well-known/oauth-protected-resource/mcp", "GET"),
            ("/.well-known/oauth-authorization-server", "GET"),
            ("/oauth/register", "POST"),
            ("/oauth/token", "POST"),
            ("/oauth/revoke", "POST"),
        ):
            opt = client.options(
                path,
                headers={
                    "Origin": foreign_origin,
                    "Access-Control-Request-Method": method,
                    "Access-Control-Request-Headers": "Authorization, Content-Type",
                },
            )
            assert opt.status_code == 204, (path, opt.status_code)
            assert opt.headers["access-control-allow-origin"] == "*"
            assert "access-control-allow-credentials" not in opt.headers

        disallowed_hdr = client.options(
            "/mcp",
            headers={
                "Origin": foreign_origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "X-Evil-Header",
            },
        )
        assert disallowed_hdr.status_code == 400

        prm_cors = client.get(
            "/.well-known/oauth-protected-resource/mcp",
            headers={"Origin": foreign_origin},
        )
        assert prm_cors.status_code == 200
        assert prm_cors.headers["access-control-allow-origin"] == "*"
        assert "access-control-allow-credentials" not in prm_cors.headers

        # 2. Protected API & interactive OAuth endpoints reject foreign origins.
        for protected_path, method in (
            ("/api/assets/", "GET"),
            ("/api/oauth/grants", "GET"),
            ("/api/oauth/authorize/decision", "POST"),
            ("/api/admin/oauth/clients", "GET"),
            ("/oauth/authorize", "GET"),
        ):
            opt_denied = client.options(
                protected_path,
                headers={
                    "Origin": foreign_origin,
                    "Access-Control-Request-Method": method,
                },
            )
            assert "access-control-allow-origin" not in opt_denied.headers
            req_denied = client.request(
                method, protected_path, headers={"Origin": foreign_origin}
            )
            assert "access-control-allow-origin" not in req_denied.headers

        # 3. Brand icon endpoints return 200 with exact MIME types & caching.
        for path, expected_mime in (
            ("/favicon.ico", "image/x-icon"),
            ("/favicon.svg", "image/svg+xml"),
            ("/apple-touch-icon.png", "image/png"),
            ("/icon-192.png", "image/png"),
        ):
            icon_resp = client.get(path)
            assert icon_resp.status_code == 200, path
            assert icon_resp.headers["content-type"].startswith(expected_mime)
            assert "max-age=86400" in icon_resp.headers["cache-control"]
            assert len(icon_resp.content) > 0

        # 4. /gpt-openapi.json excludes all OAuth/admin/token paths and schemas;
        # /llms.txt advertises OAuth 2.1 discovery on PUBLIC_BASE_URL.
        reset_rate_limiters()
        gpt = client.get("/gpt-openapi.json")
        assert gpt.status_code == 200
        spec = gpt.json()
        assert spec["servers"] == [{"url": PUBLIC_ORIGIN}]
        for path in spec["paths"]:
            assert not path.startswith("/api/oauth")
            assert not path.startswith("/api/admin")
            assert not path.startswith("/oauth")
            assert not path.startswith("/.well-known")
            assert not path.startswith("/api/tokens")
        for forbidden_schema in (
            "OAuthAuthorizePreviewResponse",
            "OAuthGrantResponse",
            "OAuthAdminClientCreateRequest",
        ):
            assert forbidden_schema not in spec["components"]["schemas"]

        llms = client.get("/llms.txt")
        assert llms.status_code == 200
        assert f"{PUBLIC_ORIGIN}/.well-known/oauth-protected-resource/mcp" in llms.text
        assert f"{PUBLIC_ORIGIN}/oauth/register" in llms.text
        assert "fd_oat_" in llms.text
        assert "fd_ort_" in llms.text

        # 5. TRUSTED_PROXY_HOPS=1 uses rightmost hop so spoofed leftmost XFF
        # cannot bypass rate limits.
        reset_rate_limiters()
        monkeypatch.setattr(
            market,
            "get_stock_data",
            lambda ticker, region="US": {
                "symbol": f"{ticker}-{region}",
                "price": 100.0,
                "currency": "USD",
            },
        )
        assert (
            client.get(
                "/api/market/stock/AAPL",
                headers={"X-Forwarded-For": "1.1.1.1, 203.0.113.10"},
            ).status_code
            == 200
        )
        assert (
            client.get(
                "/api/market/stock/MSFT",
                headers={"X-Forwarded-For": "2.2.2.2, 203.0.113.10"},
            ).status_code
            == 200
        )
        assert (
            client.get(
                "/api/market/stock/NVDA",
                headers={"X-Forwarded-For": "3.3.3.3, 203.0.113.10"},
            ).status_code
            == 429
        )
    finally:
        _close_client(client, session, engine)


def test_mcp_omits_server_info_icons_when_public_base_url_unset() -> None:
    client, _app, session, engine = _build_client(
        Settings(
            app_env="DEV",
            dev_user_id="dev-icons-test",
            public_base_url=None,
            rate_limit_enabled=False,
        )
    )
    try:
        init_resp = client.post(
            "/mcp",
            headers={
                "Authorization": "Bearer dev-icons-test",
                "Content-Type": "application/json",
                "Accept": "application/json, text/event-stream",
            },
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-03-26",
                    "capabilities": {},
                    "clientInfo": {"name": "no-icons-client", "version": "1.0.0"},
                },
            },
        )
        assert init_resp.status_code == 200
        server_info = init_resp.json()["result"]["serverInfo"]
        assert server_info["name"] == "finance-dashboard"
        assert not server_info.get("icons")
    finally:
        _close_client(client, session, engine)


def test_admin_status_deactivation_revokes_oauth_and_inactive_oat_returns_403(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """PATCH /api/users/{uid}/status revokes OAuth grants; unrevoked OAT gets 403."""
    client, _app, session, engine = _build_client(
        Settings(
            app_env="PROD",
            public_base_url=PUBLIC_ORIGIN,
            frontend_base_url=FRONTEND_ORIGIN,
            rate_limit_enabled=False,
        )
    )
    try:
        owner = models.User(
            uid="uid-owner", email="owner@example.com", role=models.UserRole.OWNER
        )
        member = models.User(
            uid="uid-member", email="member@example.com", role=models.UserRole.USER
        )
        session.add_all([owner, member])
        session.commit()

        def _verify_fb(token: str) -> dict[str, str]:
            if token == "fb-owner":
                return {"uid": "uid-owner", "email": "owner@example.com"}
            if token == "fb-member":
                return {"uid": "uid-member", "email": "member@example.com"}
            raise InvalidIdTokenError("bad")

        monkeypatch.setattr(fb_auth, "verify_id_token", _verify_fb)
        owner_fb = {"Authorization": "Bearer fb-owner"}
        member_fb = {"Authorization": "Bearer fb-member"}

        # 1. Mint OAuth tokens for member, then deactivate via admin HTTP endpoint.
        dcr_cid, tok_data = _complete_dcr_pkce_flow(client, member_fb)
        member_at = tok_data["access_token"]
        member_rt = tok_data["refresh_token"]
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {member_at}"}
            ).status_code
            == 200
        )

        deact = client.patch(
            "/api/users/uid-member/status",
            headers=owner_fb,
            json={"is_active": False},
        )
        assert deact.status_code == 200
        assert deact.json()["is_active"] is False

        grants: list[Any] = list(
            session.scalars(
                select(models.OAuthGrant).where(
                    models.OAuthGrant.user_id == "uid-member"
                )
            ).all()
        )
        assert grants and all(g.revoked_at is not None for g in grants)
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {member_at}"}
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/oauth/token",
                data={
                    "grant_type": "refresh_token",
                    "client_id": dcr_cid,
                    "refresh_token": member_rt,
                },
            ).status_code
            == 400
        )

        # 2. Reactivate member, mint fresh OAuth token, then flip is_active=False
        # directly in DB (leaving token unrevoked) to verify _verify_oauth 403 gate.
        react = client.patch(
            "/api/users/uid-member/status",
            headers=owner_fb,
            json={"is_active": True},
        )
        assert react.status_code == 200
        assert react.json()["is_active"] is True

        _cid2, tok_data2 = _complete_dcr_pkce_flow(client, member_fb)
        fresh_at = tok_data2["access_token"]
        assert (
            client.get(
                "/api/users/me", headers={"Authorization": f"Bearer {fresh_at}"}
            ).status_code
            == 200
        )

        member_row = session.get(models.User, "uid-member")
        assert member_row is not None
        member_row.is_active = False
        session.commit()

        blocked_assets = client.get(
            "/api/assets/", headers={"Authorization": f"Bearer {fresh_at}"}
        )
        assert blocked_assets.status_code == 403
        assert "inactive" in blocked_assets.json()["detail"].lower()

        blocked_me = client.get(
            "/api/users/me", headers={"Authorization": f"Bearer {fresh_at}"}
        )
        assert blocked_me.status_code == 403
    finally:
        _close_client(client, session, engine)


def test_user_deactivation_revokes_oauth_and_pats_preventing_reactivation_reuse(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Deactivation revokes OAuth grants + PATs; reactivation cannot revive them."""
    client, _app, session, engine = _build_client(
        Settings(
            app_env="PROD",
            public_base_url=PUBLIC_ORIGIN,
            frontend_base_url=FRONTEND_ORIGIN,
            rate_limit_enabled=False,
        )
    )
    try:
        owner = models.User(
            uid="uid-owner", email="owner@example.com", role=models.UserRole.OWNER
        )
        member = models.User(
            uid="uid-member", email="member@example.com", role=models.UserRole.USER
        )
        session.add_all([owner, member])
        session.commit()

        def _verify_fb(token: str) -> dict[str, str]:
            if token == "fb-owner":
                return {"uid": "uid-owner", "email": "owner@example.com"}
            if token == "fb-member":
                return {"uid": "uid-member", "email": "member@example.com"}
            raise InvalidIdTokenError("bad")

        monkeypatch.setattr(fb_auth, "verify_id_token", _verify_fb)
        owner_fb = {"Authorization": "Bearer fb-owner"}
        member_fb = {"Authorization": "Bearer fb-member"}

        # 1. Mint both an OAuth grant and a PAT for member; verify both work.
        dcr_cid, tok_data = _complete_dcr_pkce_flow(client, member_fb)
        old_at = tok_data["access_token"]
        old_rt = tok_data["refresh_token"]

        pat_resp = client.post(
            "/api/tokens",
            headers=member_fb,
            json={"name": "Member PAT", "scopes": ["assets:read"]},
        )
        assert pat_resp.status_code == 201
        old_pat = pat_resp.json()["plaintext_token"]

        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {old_at}"}
            ).status_code
            == 200
        )
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {old_pat}"}
            ).status_code
            == 200
        )

        # 2. Deactivate member -> revokes both OAuth grants and active PATs atomically.
        deact = client.patch(
            "/api/users/uid-member/status",
            headers=owner_fb,
            json={"is_active": False},
        )
        assert deact.status_code == 200
        assert deact.json()["is_active"] is False

        grants: list[Any] = list(
            session.scalars(
                select(models.OAuthGrant).where(
                    models.OAuthGrant.user_id == "uid-member"
                )
            ).all()
        )
        pats: list[Any] = list(
            session.scalars(
                select(models.ApiToken).where(
                    models.ApiToken.user_id == "uid-member"
                )
            ).all()
        )
        assert grants and all(g.revoked_at is not None for g in grants)
        assert pats and all(p.revoked_at is not None for p in pats)

        # 3. Reactivate member -> old OAuth tokens and PAT remain permanently revoked.
        react = client.patch(
            "/api/users/uid-member/status",
            headers=owner_fb,
            json={"is_active": True},
        )
        assert react.status_code == 200
        assert react.json()["is_active"] is True

        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {old_at}"}
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/oauth/token",
                data={
                    "grant_type": "refresh_token",
                    "client_id": dcr_cid,
                    "refresh_token": old_rt,
                },
            ).status_code
            == 400
        )
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {old_pat}"}
            ).status_code
            == 401
        )

        # 4. A freshly issued PAT after reactivation works normally.
        new_pat_resp = client.post(
            "/api/tokens",
            headers=member_fb,
            json={"name": "Fresh PAT", "scopes": ["assets:read"]},
        )
        assert new_pat_resp.status_code == 201
        new_pat = new_pat_resp.json()["plaintext_token"]
        assert (
            client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {new_pat}"}
            ).status_code
            == 200
        )
    finally:
        _close_client(client, session, engine)


