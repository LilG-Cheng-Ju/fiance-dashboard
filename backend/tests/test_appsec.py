"""AppSec, RBAC, IDOR, error-masking, and lifecycle regression tests."""

from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from firebase_admin import auth as fb_auth
from firebase_admin.auth import InvalidIdTokenError
from pydantic import ValidationError
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from main import create_app
from src import models, schemas
from src.config.settings import Settings
from src.core.rate_limit import SlidingWindowRateLimiter, reset_rate_limiters
from src.core.time import utcnow
from src.database import (
    Base,
    configure_sqlite_foreign_keys,
    create_engine_from_url,
    get_db,
    postgres_connect_args,
)
from src.dependencies.auth import AuthContext, AuthMethod, require_auth_context
from src.services import market
from src.services.asset_service import AssetService
from src.services.snapshot_service import SnapshotService
from src.services.user_service import UserService
from src.utils import TTLCache


def _build_isolated_client(
    settings: Settings,
) -> tuple[TestClient, FastAPI, Session, Engine]:
    """Create an isolated TestClient and SQLite FK-enforced session."""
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

    @app.get("/_test/boom")
    def _boom() -> None:
        raise RuntimeError("sensitive postgres dsn leak")

    return TestClient(app), app, session, engine


def _close_isolated_client(
    test_client: TestClient, session: Session, engine: Engine
) -> None:
    test_client.close()
    session.close()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    reset_rate_limiters()


def test_transaction_create_blocks_cross_user_idor_and_allows_zero_tx_asset(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    test_client, _app, session, engine = _build_isolated_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:

        def _verify_token(token: str) -> dict[str, str]:
            if token == "tok-victim":
                return {"uid": "uid-victim", "email": "victim@example.com"}
            if token == "tok-attacker":
                return {"uid": "uid-attacker", "email": "attacker@example.com"}
            raise InvalidIdTokenError("unknown")

        monkeypatch.setattr(fb_auth, "verify_id_token", _verify_token)

        victim_hdrs = {"Authorization": "Bearer tok-victim"}
        attacker_hdrs = {"Authorization": "Bearer tok-attacker"}

        victim_asset_resp = test_client.post(
            "/api/assets/",
            headers=victim_hdrs,
            json={
                "name": "Victim Bank",
                "asset_type": "CASH",
                "currency": "TWD",
                "initial_quantity": 1000.0,
                "initial_total_cost": 1000.0,
            },
        )
        assert victim_asset_resp.status_code == 201
        victim_asset_id = victim_asset_resp.json()["id"]

        # Attacker holds a tx (previously bypassed IDOR via cartesian join).
        attacker_funded = test_client.post(
            "/api/assets/",
            headers=attacker_hdrs,
            json={
                "name": "Attacker Bank",
                "asset_type": "CASH",
                "currency": "TWD",
                "initial_quantity": 500.0,
                "initial_total_cost": 500.0,
            },
        )
        assert attacker_funded.status_code == 201

        idor_resp = test_client.post(
            "/api/transactions",
            headers=attacker_hdrs,
            json={
                "asset_id": victim_asset_id,
                "transaction_type": "WITHDRAW",
                "amount": -900.0,
                "quantity_change": -900.0,
            },
        )
        assert idor_resp.status_code == 404

        victim_assets = test_client.get("/api/assets/", headers=victim_hdrs).json()
        assert victim_assets[0]["book_value"] == 1000.0

        # A zero-balance asset has zero transactions and must accept its first tx.
        zero_tx_user_hdrs = {"Authorization": "Bearer tok-zero"}

        def _verify_zero(token: str) -> dict[str, str]:
            if token == "tok-zero":
                return {"uid": "uid-zero", "email": "zero@example.com"}
            raise InvalidIdTokenError("unknown")

        monkeypatch.setattr(fb_auth, "verify_id_token", _verify_zero)

        empty_asset_resp = test_client.post(
            "/api/assets/",
            headers=zero_tx_user_hdrs,
            json={
                "name": "Zero Wallet",
                "asset_type": "CASH",
                "currency": "TWD",
                "initial_quantity": 0.0,
                "initial_total_cost": 0.0,
            },
        )
        assert empty_asset_resp.status_code == 201
        empty_asset_id = empty_asset_resp.json()["id"]

        first_tx_resp = test_client.post(
            "/api/transactions",
            headers=zero_tx_user_hdrs,
            json={
                "asset_id": empty_asset_id,
                "transaction_type": "DEPOSIT",
                "amount": 250.0,
                "quantity_change": 250.0,
            },
        )
        assert first_tx_resp.status_code == 200
        assert first_tx_resp.json()["balance_after"] == 250.0
    finally:
        _close_isolated_client(test_client, session, engine)


def test_snapshot_capture_all_fails_closed_when_cron_secret_unset_or_wrong(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    unconfigured_client, _app_a, session_a, engine_a = _build_isolated_client(
        Settings(app_env="PROD", cron_secret="", rate_limit_enabled=False)
    )
    try:
        resp_503 = unconfigured_client.post(
            "/api/snapshots/capture-all",
            headers={"X-Cron-Secret": "anything"},
        )
        assert resp_503.status_code == 503
    finally:
        _close_isolated_client(unconfigured_client, session_a, engine_a)

    configured_client, _app_b, session_b, engine_b = _build_isolated_client(
        Settings(
            app_env="PROD",
            cron_secret="cron-secret-value",
            rate_limit_enabled=False,
        )
    )
    try:
        session_b.add(
            models.User(
                uid="snap-u1",
                email="snap@example.com",
                role=models.UserRole.USER,
            )
        )
        session_b.commit()

        assert (
            configured_client.post("/api/snapshots/capture-all").status_code == 403
        )
        assert (
            configured_client.post(
                "/api/snapshots/capture-all",
                headers={"X-Cron-Secret": "wrong-secret"},
            ).status_code
            == 403
        )

        ok_resp = configured_client.post(
            "/api/snapshots/capture-all",
            headers={"X-Cron-Secret": "cron-secret-value"},
        )
        assert ok_resp.status_code == 200
        ok_body = ok_resp.json()
        assert ok_body["total"] == 1
        assert ok_body["succeeded"] == 1
        assert ok_body["failed"] == 0
        assert "details" not in ok_body
        assert "snap-u1" not in str(ok_body)

        def _boom(*_args: object, **_kwargs: object) -> float:
            raise RuntimeError("sensitive internal traceback info")

        monkeypatch.setattr(SnapshotService, "create_daily_snapshot", _boom)
        err_resp = configured_client.post(
            "/api/snapshots/capture-all",
            headers={"X-Cron-Secret": "cron-secret-value"},
        )
        assert err_resp.status_code == 200
        err_body = err_resp.json()
        assert err_body["total"] == 1
        assert err_body["succeeded"] == 0
        assert err_body["failed"] == 1
        assert "details" not in err_body
        assert "sensitive" not in str(err_body)
        assert "snap-u1" not in str(err_body)
    finally:
        _close_isolated_client(configured_client, session_b, engine_b)


def test_role_update_prevents_admin_escalation_and_pat_mutations(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    test_client, app, session, engine = _build_isolated_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        owner = models.User(
            uid="uid-owner", email="owner@example.com", role=models.UserRole.OWNER
        )
        admin = models.User(
            uid="uid-admin", email="admin@example.com", role=models.UserRole.ADMIN
        )
        other_admin = models.User(
            uid="uid-admin-2",
            email="admin2@example.com",
            role=models.UserRole.ADMIN,
        )
        member = models.User(
            uid="uid-user", email="user@example.com", role=models.UserRole.USER
        )
        session.add_all([owner, admin, other_admin, member])
        session.commit()

        def _verify_token(token: str) -> dict[str, str]:
            mapping = {
                "tok-owner": {"uid": "uid-owner", "email": "owner@example.com"},
                "tok-admin": {"uid": "uid-admin", "email": "admin@example.com"},
            }
            if token in mapping:
                return mapping[token]
            raise InvalidIdTokenError("bad")

        monkeypatch.setattr(fb_auth, "verify_id_token", _verify_token)

        admin_hdrs = {"Authorization": "Bearer tok-admin"}
        owner_hdrs = {"Authorization": "Bearer tok-owner"}

        # ADMIN cannot promote to ADMIN or OWNER, nor modify existing ADMIN/OWNER.
        assert (
            test_client.patch(
                "/api/users/uid-user/role",
                headers=admin_hdrs,
                json={"role": "ADMIN"},
            ).status_code
            == 403
        )
        assert (
            test_client.patch(
                "/api/users/uid-user/role",
                headers=admin_hdrs,
                json={"role": "OWNER"},
            ).status_code
            == 403
        )
        assert (
            test_client.patch(
                "/api/users/uid-owner/role",
                headers=admin_hdrs,
                json={"role": "USER"},
            ).status_code
            == 403
        )
        assert (
            test_client.patch(
                "/api/users/uid-admin-2/role",
                headers=admin_hdrs,
                json={"role": "USER"},
            ).status_code
            == 403
        )

        # ADMIN can still promote USER to FRIEND.
        friend_resp = test_client.patch(
            "/api/users/uid-user/role",
            headers=admin_hdrs,
            json={"role": "FRIEND"},
        )
        assert friend_resp.status_code == 200
        assert friend_resp.json()["role"] == "FRIEND"

        # OWNER can promote USER to ADMIN.
        admin_promo = test_client.patch(
            "/api/users/uid-user/role",
            headers=owner_hdrs,
            json={"role": "ADMIN"},
        )
        assert admin_promo.status_code == 200
        assert admin_promo.json()["role"] == "ADMIN"

        # Personal API Tokens are blocked from human-only account and admin routes.
        app.dependency_overrides[require_auth_context] = lambda: AuthContext(
            user=owner, method=AuthMethod.PAT
        )
        assert (
            test_client.patch(
                "/api/users/uid-user/role",
                json={"role": "USER"},
            ).status_code
            == 403
        )
        assert test_client.post("/api/users/me/mark-prompt-seen").status_code == 403
        assert (
            test_client.post(
                "/api/friend-codes/redeem", json={"code": "G-FRIEND-1234"}
            ).status_code
            == 403
        )
        assert test_client.delete("/api/users/uid-user").status_code == 403
    finally:
        _close_isolated_client(test_client, session, engine)


def test_delete_user_cleans_fk_dependencies_under_sqlite_fk_enforcement(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    test_client, _app, session, engine = _build_isolated_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        owner = models.User(
            uid="uid-owner", email="owner@example.com", role=models.UserRole.OWNER
        )
        admin = models.User(
            uid="uid-admin", email="admin@example.com", role=models.UserRole.ADMIN
        )
        target = models.User(
            uid="uid-target", email="target@example.com", role=models.UserRole.FRIEND
        )
        session.add_all([owner, admin, target])
        session.commit()

        AssetService.create_asset(
            session,
            schemas.AssetCreate(
                name="Target Cash",
                asset_type=models.AssetType.CASH,
                currency="TWD",
                initial_quantity=1000.0,
                initial_total_cost=1000.0,
            ),
            "uid-target",
        )
        session.add(
            models.AssetSnapshot(
                user_id="uid-target",
                snapshot_date=date(2026, 4, 1),
                total_net_worth=1000.0,
                breakdown={"CASH": 1000.0},
            )
        )
        session.add(
            models.FriendCode(
                code="G-FRIEND-USED0001",
                is_used=True,
                used_by_uid="uid-target",
                used_at=utcnow(),
            )
        )
        session.commit()

        def _verify_token(token: str) -> dict[str, str]:
            if token == "tok-owner":
                return {"uid": "uid-owner", "email": "owner@example.com"}
            if token == "tok-admin":
                return {"uid": "uid-admin", "email": "admin@example.com"}
            raise InvalidIdTokenError("bad")

        monkeypatch.setattr(fb_auth, "verify_id_token", _verify_token)

        assert (
            test_client.delete(
                "/api/users/uid-target",
                headers={"Authorization": "Bearer tok-admin"},
            ).status_code
            == 403
        )

        del_resp = test_client.delete(
            "/api/users/uid-target",
            headers={"Authorization": "Bearer tok-owner"},
        )
        assert del_resp.status_code == 204

        assert session.query(models.User).filter_by(uid="uid-target").first() is None
        assert session.query(models.Asset).filter_by(user_id="uid-target").count() == 0
        assert (
            session.query(models.Transaction).filter_by(user_id="uid-target").count()
            == 0
        )
        assert (
            session.query(models.AssetSnapshot)
            .filter_by(user_id="uid-target")
            .count()
            == 0
        )
        code = (
            session.query(models.FriendCode)
            .filter_by(code="G-FRIEND-USED0001")
            .one()
        )
        assert code.used_by_uid is None
    finally:
        _close_isolated_client(test_client, session, engine)


def test_paid_user_cannot_downgrade_via_friend_code_redeem(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    test_client, _app, session, engine = _build_isolated_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        paid_user = models.User(
            uid="uid-paid", email="paid@example.com", role=models.UserRole.PAID
        )
        code = models.FriendCode(code="G-FRIEND-VALID123", is_used=False)
        session.add_all([paid_user, code])
        session.commit()

        monkeypatch.setattr(
            fb_auth,
            "verify_id_token",
            lambda _tok: {"uid": "uid-paid", "email": "paid@example.com"},
        )

        resp = test_client.post(
            "/api/friend-codes/redeem",
            headers={"Authorization": "Bearer tok-paid"},
            json={"code": "G-FRIEND-VALID123"},
        )
        assert resp.status_code == 400

        session.refresh(paid_user)
        session.refresh(code)
        assert paid_user.role == models.UserRole.PAID
        assert code.is_used is False
    finally:
        _close_isolated_client(test_client, session, engine)


def test_prod_surface_hardening_security_headers_and_error_masking() -> None:
    test_client, _app, session, engine = _build_isolated_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        assert test_client.get("/docs").status_code == 404
        assert test_client.get("/redoc").status_code == 404
        assert test_client.get("/openapi.json").status_code == 404

        health = test_client.get("/healthz", headers={"X-Request-ID": "req-ok_123"})
        assert health.status_code == 200
        assert health.json() == {
            "status": "ok",
            "service": "finance-dashboard-api",
        }
        assert "env" not in health.json()
        assert health.headers["X-Request-ID"] == "req-ok_123"
        assert health.headers["X-Content-Type-Options"] == "nosniff"
        assert health.headers["X-Frame-Options"] == "DENY"
        assert health.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
        assert (
            health.headers["Permissions-Policy"]
            == "geolocation=(), microphone=(), camera=()"
        )

        bad_req_id = test_client.get(
            "/healthz", headers={"X-Request-ID": "invalid id!@#"}
        )
        assert bad_req_id.status_code == 200
        assert bad_req_id.headers["X-Request-ID"] != "invalid id!@#"

        boom = test_client.get("/_test/boom", headers={"X-Request-ID": "trace-500"})
        assert boom.status_code == 500
        assert boom.json() == {
            "detail": "Internal server error",
            "request_id": "trace-500",
        }
        assert "sensitive" not in boom.text
        assert boom.headers["X-Content-Type-Options"] == "nosniff"
        assert boom.headers["X-Frame-Options"] == "DENY"
        assert (
            boom.headers["Content-Security-Policy"]
            == "default-src 'none'; frame-ancestors 'none'"
        )
    finally:
        _close_isolated_client(test_client, session, engine)


def test_csp_and_no_store_cache_control_headers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    expected_strict_csp = "default-src 'none'; frame-ancestors 'none'"
    prod_client, prod_app, prod_session, prod_engine = _build_isolated_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:

        @prod_app.get("/api/_test/boom")
        def _api_boom() -> None:
            raise RuntimeError("sensitive api boom")

        monkeypatch.setattr(
            market,
            "get_stock_data",
            lambda ticker, region="US": {
                "symbol": f"{ticker}-{region}",
                "price": 100.0,
                "currency": "USD",
            },
        )

        for path in ("/", "/healthz", "/docs", "/redoc", "/openapi.json"):
            resp = prod_client.get(path)
            assert resp.headers["Content-Security-Policy"] == expected_strict_csp
            assert "no-store" not in resp.headers.get("Cache-Control", "")

        api_ok = prod_client.get("/api/market/stock/AAPL")
        assert api_ok.status_code == 200
        assert api_ok.headers["Content-Security-Policy"] == expected_strict_csp
        assert api_ok.headers["Cache-Control"] == "no-store"

        api_unauth = prod_client.get("/api/users/me")
        assert api_unauth.status_code == 401
        assert api_unauth.headers["Content-Security-Policy"] == expected_strict_csp
        assert api_unauth.headers["Cache-Control"] == "no-store"

        api_not_found = prod_client.get("/api/nonexistent")
        assert api_not_found.status_code == 404
        assert api_not_found.headers["Content-Security-Policy"] == expected_strict_csp
        assert api_not_found.headers["Cache-Control"] == "no-store"

        api_root = prod_client.get("/api")
        assert api_root.status_code == 404
        assert api_root.headers["Content-Security-Policy"] == expected_strict_csp
        assert api_root.headers["Cache-Control"] == "no-store"

        api_500 = prod_client.get("/api/_test/boom")
        assert api_500.status_code == 500
        assert api_500.headers["Content-Security-Policy"] == expected_strict_csp
        assert api_500.headers["Cache-Control"] == "no-store"

        mcp_unauth = prod_client.post("/mcp", json={"jsonrpc": "2.0", "id": 1})
        assert mcp_unauth.status_code == 401
        assert mcp_unauth.headers["Content-Security-Policy"] == expected_strict_csp
        assert mcp_unauth.headers["Cache-Control"] == "no-store"

        mcp_not_found = prod_client.get("/mcp/nonexistent")
        assert mcp_not_found.status_code == 404
        assert mcp_not_found.headers["Content-Security-Policy"] == expected_strict_csp
        assert mcp_not_found.headers["Cache-Control"] == "no-store"
    finally:
        _close_isolated_client(prod_client, prod_session, prod_engine)

    dev_client, _dev_app, dev_session, dev_engine = _build_isolated_client(
        Settings(app_env="DEV", rate_limit_enabled=False)
    )
    try:
        for docs_path in (
            "/docs",
            "/redoc",
            "/openapi.json",
            "/docs/oauth2-redirect",
            "/redoc/assets",
        ):
            docs_resp = dev_client.get(docs_path)
            assert (
                docs_resp.headers["Content-Security-Policy"] == "frame-ancestors 'none'"
            )

        dev_health = dev_client.get("/healthz")
        assert dev_health.status_code == 200
        assert dev_health.headers["Content-Security-Policy"] == expected_strict_csp
        assert "no-store" not in dev_health.headers.get("Cache-Control", "")

        dev_api_unauth = dev_client.get("/api/users/me")
        assert dev_api_unauth.status_code == 401
        assert dev_api_unauth.headers["Content-Security-Policy"] == expected_strict_csp
        assert dev_api_unauth.headers["Cache-Control"] == "no-store"
    finally:
        _close_isolated_client(dev_client, dev_session, dev_engine)


def test_owner_role_precedence_and_null_meta_data_handling(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = Settings(
        app_env="PROD",
        owner_emails="Boss@Example.com",
        admin_emails="boss@example.com, ops@example.com",
        rate_limit_enabled=False,
    )
    assert (
        UserService.determine_role("BOSS@example.com", settings=settings)
        == models.UserRole.OWNER
    )
    assert (
        UserService.determine_role("ops@example.com", settings=settings)
        == models.UserRole.ADMIN
    )
    assert (
        UserService.determine_role("member@example.com", settings=settings)
        == models.UserRole.USER
    )

    test_client, _app, session, engine = _build_isolated_client(settings)
    try:
        monkeypatch.setattr(
            fb_auth,
            "verify_id_token",
            lambda _tok: {"uid": "uid-boss", "email": "Boss@Example.com"},
        )
        monkeypatch.setattr(
            AssetService,
            "fetch_and_update_logo",
            lambda _asset_id: None,
        )

        resp = test_client.post(
            "/api/assets/",
            headers={"Authorization": "Bearer tok-boss"},
            json={
                "name": "Apple",
                "asset_type": "STOCK",
                "currency": "USD",
                "symbol": "AAPL",
                "initial_quantity": 2.0,
                "initial_total_cost": 400.0,
                "meta_data": None,
            },
        )
        assert resp.status_code == 201
        assert resp.json()["meta_data"] == {"website": None, "logo_url": None}
    finally:
        _close_isolated_client(test_client, session, engine)


def test_settings_rejects_wildcard_cors_and_market_rate_limit_and_error_sanitization(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with pytest.raises(ValidationError):
        Settings(cors_origins="*")

    test_client, _app, session, engine = _build_isolated_client(
        Settings(
            app_env="PROD",
            rate_limit_enabled=True,
            rate_limit_market_per_min=2,
        )
    )
    try:

        def _explode_stock(*_args: object, **_kwargs: object) -> dict[str, Any]:
            raise RuntimeError("raw upstream socket details")

        monkeypatch.setattr(market, "get_stock_data", _explode_stock)

        err_resp = test_client.get("/api/market/stock/AAPL")
        assert err_resp.status_code == 500
        assert err_resp.json()["detail"] == "Failed to fetch stock price"
        assert "socket" not in err_resp.text

        monkeypatch.setattr(
            market,
            "get_stock_data",
            lambda ticker, region="US": {
                "symbol": f"{ticker}-{region}",
                "price": 100.0,
                "currency": "USD",
            },
        )
        assert test_client.get("/api/market/stock/NVDA").status_code == 200
        blocked = test_client.get("/api/market/stock/MSFT")
        assert blocked.status_code == 429
        assert int(blocked.headers["Retry-After"]) >= 1
    finally:
        _close_isolated_client(test_client, session, engine)


def test_login_throttling_and_safe_sort_fallback() -> None:
    test_client, _app, session, engine = _build_isolated_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        from src.core.time import utcnow

        recent_login = utcnow() - timedelta(seconds=30)
        user = models.User(
            uid="uid-throttle",
            email="throttle@example.com",
            role=models.UserRole.USER,
            last_login_at=recent_login,
        )
        session.add(user)
        session.commit()

        UserService.record_login(session, user, models.UserRole.USER)
        session.refresh(user)
        assert user.last_login_at == recent_login

        UserService.record_login(session, user, models.UserRole.ADMIN)
        session.refresh(user)
        assert user.role == models.UserRole.ADMIN

        old_login = utcnow() - timedelta(seconds=600)
        user.last_login_at = old_login
        session.commit()
        UserService.record_login(session, user, models.UserRole.USER)
        session.refresh(user)
        assert user.last_login_at is not None
        assert user.last_login_at > old_login

        # Unknown sort_by falls back cleanly to created_at without raising.
        users = UserService.get_users(session, sort_by="__class__")
        assert len(users) == 1
    finally:
        _close_isolated_client(test_client, session, engine)


def test_query_limit_bounds_and_explicit_null_asset_update(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    test_client, _app, session, engine = _build_isolated_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        admin = models.User(
            uid="uid-admin", email="admin@example.com", role=models.UserRole.ADMIN
        )
        session.add(admin)
        session.commit()

        monkeypatch.setattr(
            fb_auth,
            "verify_id_token",
            lambda _tok: {"uid": "uid-admin", "email": "admin@example.com"},
        )
        admin_hdrs = {"Authorization": "Bearer tok-admin"}

        assert (
            test_client.get(
                "/api/users?skip=0&limit=200", headers=admin_hdrs
            ).status_code
            == 200
        )
        assert (
            test_client.get(
                "/api/users?skip=0&limit=201", headers=admin_hdrs
            ).status_code
            == 422
        )

        asset = AssetService.create_asset(
            session,
            schemas.AssetCreate(
                name="Original Cash",
                asset_type=models.AssetType.CASH,
                currency="TWD",
                initial_quantity=100.0,
                initial_total_cost=100.0,
            ),
            "uid-admin",
        )
        assert (
            test_client.patch(
                f"/api/assets/{asset.id}",
                headers=admin_hdrs,
                json={"name": None},
            ).status_code
            == 422
        )
        assert (
            test_client.patch(
                f"/api/assets/{asset.id}",
                headers=admin_hdrs,
                json={"include_in_net_worth": None},
            ).status_code
            == 422
        )
        assert (
            test_client.get(
                f"/api/assets/{asset.id}/transactions?limit=501", headers=admin_hdrs
            ).status_code
            == 422
        )
    finally:
        _close_isolated_client(test_client, session, engine)


def test_spoofed_x_forwarded_for_does_not_bypass_ip_rate_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with pytest.raises(ValidationError):
        Settings(rate_limit_market_per_min=0)
    with pytest.raises(ValidationError):
        Settings(rate_limit_auth_actions_per_min=-1)

    test_client, _app, session, engine = _build_isolated_client(
        Settings(
            app_env="PROD",
            rate_limit_enabled=True,
            rate_limit_market_per_min=2,
        )
    )
    try:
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
            test_client.get(
                "/api/market/stock/AAPL", headers={"X-Forwarded-For": "1.2.3.4"}
            ).status_code
            == 200
        )
        assert (
            test_client.get(
                "/api/market/stock/MSFT", headers={"X-Forwarded-For": "5.6.7.8"}
            ).status_code
            == 200
        )
        blocked = test_client.get(
            "/api/market/stock/NVDA", headers={"X-Forwarded-For": "9.10.11.12"}
        )
        assert blocked.status_code == 429
    finally:
        _close_isolated_client(test_client, session, engine)


def test_concurrent_rate_limiter_and_ttl_cache_eviction_are_thread_safe() -> None:
    limiter = SlidingWindowRateLimiter(max_keys=16)
    cache = TTLCache(ttl_seconds=60, max_size=16)

    def _exercise_limiter(worker_id: int) -> None:
        for step in range(80):
            key = f"k-{(worker_id * 17 + step) % 40}"
            limiter.check(key, limit=5, window_sec=60.0)
            if step == 40 and worker_id == 0:
                limiter.reset()

    def _exercise_cache(worker_id: int) -> None:
        for step in range(80):
            key = f"c-{(worker_id * 13 + step) % 40}"
            cache.set(key, step)
            cache.get(key)
            if step == 40 and worker_id == 0:
                cache.clear()

    with ThreadPoolExecutor(max_workers=8) as pool:
        limiter_futures = [pool.submit(_exercise_limiter, idx) for idx in range(8)]
        cache_futures = [pool.submit(_exercise_cache, idx) for idx in range(8)]
        for fut in limiter_futures + cache_futures:
            fut.result()


def test_non_ascii_secrets_and_bearer_tokens_fail_closed_without_500(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dev_client, _app, session, engine = _build_isolated_client(
        Settings(
            app_env="DEV",
            dev_user_id="dev-local-user",
            cron_secret="cron-secret-ascii",
            rate_limit_enabled=False,
        )
    )
    try:
        cron_resp = dev_client.post(
            "/api/snapshots/capture-all",
            headers={b"X-Cron-Secret": "caf\xe9-secret".encode()},
        )
        assert cron_resp.status_code == 403

        def _reject_non_ascii(_token: str) -> dict[str, str]:
            raise InvalidIdTokenError("invalid token")

        monkeypatch.setattr(fb_auth, "verify_id_token", _reject_non_ascii)
        auth_resp = dev_client.get(
            "/api/users/me",
            headers={b"Authorization": "Bearer caf\xe9-token".encode()},
        )
        assert auth_resp.status_code == 401
    finally:
        _close_isolated_client(dev_client, session, engine)


def test_create_engine_from_psycopg_url_and_case_insensitive_app_env() -> None:
    for url in (
        "postgresql://user:pass@localhost:6543/db",
        "postgresql+psycopg://user:pass@localhost:6543/db",
    ):
        assert postgres_connect_args(url) == {"prepare_threshold": None}
        pg_engine = create_engine_from_url(url)
        try:
            assert pg_engine.dialect.name == "postgresql"
            assert pg_engine.dialect.driver == "psycopg"
        finally:
            pg_engine.dispose()

    psycopg2_url = "postgresql+psycopg2://user:pass@localhost:6543/db"
    assert postgres_connect_args(psycopg2_url) == {}

    legacy_pg = Settings.model_validate(
        {"database_url": "postgres://user:pass@localhost:6543/db"}
    )
    assert legacy_pg.database_url == "postgresql+psycopg://user:pass@localhost:6543/db"
    bare_pg = Settings.model_validate(
        {"database_url": "postgresql://user:pass@localhost:6543/db"}
    )
    assert bare_pg.database_url == "postgresql+psycopg://user:pass@localhost:6543/db"

    prod_settings = Settings.model_validate({"app_env": "prod"})
    assert prod_settings.app_env == "PROD"
    dev_settings = Settings.model_validate({"app_env": " dev "})
    assert dev_settings.app_env == "DEV"


def test_user_email_collision_rejects_pk_overwrite_and_security_helpers(
    client: TestClient,
    db_session: Session,
) -> None:
    import logging

    from fastapi import HTTPException

    from src.core.logging import SecretRedactionFilter
    from src.services.market import (
        CircuitBreaker,
        UpstreamUnavailableError,
        sanitize_external_http_url,
    )
    from src.services.user_service import UserService

    existing = UserService.create_user(
        db_session, "uid-original", "dup@example.com", models.UserRole.USER
    )
    with pytest.raises(HTTPException) as exc_info:
        UserService.get_or_create_user(db_session, "uid-hijack", "dup@example.com")
    assert exc_info.value.status_code == 409
    assert UserService.get_user(db_session, "uid-original") is existing
    assert UserService.get_user(db_session, "uid-hijack") is None

    clean_url = "https://example.com/path"
    assert sanitize_external_http_url(clean_url) == clean_url
    assert sanitize_external_http_url("javascript:alert(1)") is None
    assert sanitize_external_http_url("file:///etc/passwd") is None
    assert sanitize_external_http_url("https://user:pass@example.com") is None

    ready_resp = client.get("/readyz")
    assert ready_resp.status_code == 200
    assert ready_resp.json() == {
        "status": "ok",
        "service": "finance-dashboard-api",
        "database": "ok",
    }

    redactor = SecretRedactionFilter()
    record = logging.LogRecord(
        "test",
        logging.INFO,
        __file__,
        1,
        "auth=%s pat=%s oat=%s ort=%s url=%s",
        (
            "Bearer super-secret-jwt",
            "fd_pat_abc12345",
            "fd_oat_access9876",
            "fd_ort_refresh5432",
            "https://img.logo.dev/a.com?token=pk_secret",
        ),
        None,
    )
    assert redactor.filter(record)
    assert "super-secret-jwt" not in record.getMessage()
    assert "fd_pat_abc12345" not in record.getMessage()
    assert "fd_oat_access9876" not in record.getMessage()
    assert "fd_ort_refresh5432" not in record.getMessage()
    assert "pk_secret" not in record.getMessage()

    now_val = [0.0]
    breaker = CircuitBreaker(
        "test-yf",
        failure_threshold=2,
        recovery_sec=10.0,
        clock=lambda: now_val[0],
    )
    breaker.before_call()
    breaker.record_failure()
    breaker.before_call()
    breaker.record_failure()
    with pytest.raises(UpstreamUnavailableError):
        breaker.before_call()
    now_val[0] = 11.0
    breaker.before_call()
    breaker.record_success()
    assert breaker.state == "closed"


def test_schemas_reject_non_finite_floats_invalid_fx_and_bad_currencies() -> None:
    for bad_float in (float("nan"), float("inf"), float("-inf")):
        with pytest.raises(ValidationError):
            schemas.AssetCreate(
                name="Bad Float",
                asset_type=models.AssetType.CASH,
                currency="TWD",
                initial_quantity=bad_float,
                initial_total_cost=0.0,
            )
        with pytest.raises(ValidationError):
            schemas.TransactionCreate(
                asset_id=1,
                transaction_type=models.TransactionType.DEPOSIT,
                amount=bad_float,
            )

    for bad_rate in (0.0, -1.5, float("nan")):
        with pytest.raises(ValidationError):
            schemas.AssetCreate(
                name="Bad FX",
                asset_type=models.AssetType.CASH,
                currency="USD",
                exchange_rate=bad_rate,
            )
        with pytest.raises(ValidationError):
            schemas.TransactionCreate(
                asset_id=1,
                transaction_type=models.TransactionType.DEPOSIT,
                amount=100.0,
                exchange_rate=bad_rate,
            )

    for bad_currency in ("", "US", "USDD", "12A"):
        with pytest.raises(ValidationError):
            schemas.AssetCreate(
                name="Bad Currency",
                asset_type=models.AssetType.CASH,
                currency=bad_currency,
            )
        with pytest.raises(ValidationError):
            schemas.TransactionCreate(
                asset_id=1,
                transaction_type=models.TransactionType.DEPOSIT,
                amount=100.0,
                source_currency=bad_currency or "US",
            )

    with pytest.raises(ValidationError):
        schemas.AssetCreate(
            name="   ",
            asset_type=models.AssetType.CASH,
            currency="TWD",
        )
    with pytest.raises(ValidationError):
        schemas.AssetUpdate(name="   ")


def test_admin_user_status_rbac_and_self_protection_guards(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Cover PATCH /api/users/{uid}/status RBAC matrix and self-protection guards."""
    from src.dependencies.auth import ALL_SCOPES, generate_personal_token

    test_client, _app, session, engine = _build_isolated_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        owner = models.User(
            uid="uid-owner", email="owner@example.com", role=models.UserRole.OWNER
        )
        owner2 = models.User(
            uid="uid-owner-2", email="owner2@example.com", role=models.UserRole.OWNER
        )
        admin = models.User(
            uid="uid-admin", email="admin@example.com", role=models.UserRole.ADMIN
        )
        admin2 = models.User(
            uid="uid-admin-2", email="admin2@example.com", role=models.UserRole.ADMIN
        )
        user = models.User(
            uid="uid-user", email="user@example.com", role=models.UserRole.USER
        )
        session.add_all([owner, owner2, admin, admin2, user])
        session.flush()

        user_pat, user_prefix, user_hash = generate_personal_token()
        session.add(
            models.ApiToken(
                user_id="uid-user",
                name="user-pat",
                token_prefix=user_prefix,
                token_hash=user_hash,
                scopes=list(ALL_SCOPES),
            )
        )
        owner_pat, owner_prefix, owner_hash = generate_personal_token()
        session.add(
            models.ApiToken(
                user_id="uid-owner",
                name="owner-pat",
                token_prefix=owner_prefix,
                token_hash=owner_hash,
                scopes=list(ALL_SCOPES),
            )
        )
        session.commit()

        def _verify_token(token: str) -> dict[str, str]:
            mapping = {
                "tok-owner": {"uid": "uid-owner", "email": "owner@example.com"},
                "tok-admin": {"uid": "uid-admin", "email": "admin@example.com"},
                "tok-user": {"uid": "uid-user", "email": "user@example.com"},
            }
            if token in mapping:
                return mapping[token]
            raise InvalidIdTokenError("bad")

        monkeypatch.setattr(fb_auth, "verify_id_token", _verify_token)

        owner_hdrs = {"Authorization": "Bearer tok-owner"}
        admin_hdrs = {"Authorization": "Bearer tok-admin"}
        user_hdrs = {"Authorization": "Bearer tok-user"}
        user_pat_hdrs = {"Authorization": f"Bearer {user_pat}"}
        owner_pat_hdrs = {"Authorization": f"Bearer {owner_pat}"}

        # Verify is_active is included across GET /api/users/me, GET /api/users, role.
        me_resp = test_client.get("/api/users/me", headers=owner_hdrs)
        assert me_resp.status_code == 200
        assert me_resp.json()["is_active"] is True

        list_resp = test_client.get("/api/users", headers=owner_hdrs)
        assert list_resp.status_code == 200
        assert all("is_active" in item for item in list_resp.json())

        # Self-protection guards (400) across status, role, and delete.
        for hdrs, self_uid in ((owner_hdrs, "uid-owner"), (admin_hdrs, "uid-admin")):
            assert (
                test_client.patch(
                    f"/api/users/{self_uid}/status",
                    headers=hdrs,
                    json={"is_active": False},
                ).status_code
                == 400
            )
            assert (
                test_client.patch(
                    f"/api/users/{self_uid}/role",
                    headers=hdrs,
                    json={"role": "USER"},
                ).status_code
                == 400
            )
        assert (
            test_client.delete("/api/users/uid-owner", headers=owner_hdrs).status_code
            == 400
        )

        # Regular USER and PAT are forbidden (403); unknown uid returns 404.
        assert (
            test_client.patch(
                "/api/users/uid-admin/status",
                headers=user_hdrs,
                json={"is_active": False},
            ).status_code
            == 403
        )
        assert (
            test_client.patch(
                "/api/users/uid-user/status",
                headers=owner_pat_hdrs,
                json={"is_active": False},
            ).status_code
            == 403
        )
        assert (
            test_client.patch(
                "/api/users/uid-missing/status",
                headers=owner_hdrs,
                json={"is_active": False},
            ).status_code
            == 404
        )

        # ADMIN cannot deactivate/reactivate ADMIN or OWNER (403).
        for target_uid in ("uid-admin-2", "uid-owner"):
            assert (
                test_client.patch(
                    f"/api/users/{target_uid}/status",
                    headers=admin_hdrs,
                    json={"is_active": False},
                ).status_code
                == 403
            )

        # ADMIN can deactivate and reactivate a regular USER (200).
        deact_user = test_client.patch(
            "/api/users/uid-user/status",
            headers=admin_hdrs,
            json={"is_active": False},
        )
        assert deact_user.status_code == 200
        assert deact_user.json()["is_active"] is False

        # Deactivated user is rejected with 403 on Firebase and 401 on revoked PAT.
        assert (
            test_client.get("/api/users/me", headers=user_hdrs).status_code == 403
        )
        assert (
            test_client.get("/api/assets/", headers=user_pat_hdrs).status_code == 401
        )

        react_user = test_client.patch(
            "/api/users/uid-user/status",
            headers=admin_hdrs,
            json={"is_active": True},
        )
        assert react_user.status_code == 200
        assert react_user.json()["is_active"] is True
        assert (
            test_client.get("/api/users/me", headers=user_hdrs).status_code == 200
        )
        # Previously revoked PAT remains unusable after reactivation.
        assert (
            test_client.get("/api/assets/", headers=user_pat_hdrs).status_code == 401
        )

        # OWNER can deactivate & reactivate USER, ADMIN, and another OWNER (200).
        for target_uid in ("uid-user", "uid-admin-2", "uid-owner-2"):
            off = test_client.patch(
                f"/api/users/{target_uid}/status",
                headers=owner_hdrs,
                json={"is_active": False},
            )
            assert off.status_code == 200
            assert off.json()["is_active"] is False

            on = test_client.patch(
                f"/api/users/{target_uid}/status",
                headers=owner_hdrs,
                json={"is_active": True},
            )
            assert on.status_code == 200
            assert on.json()["is_active"] is True
    finally:
        _close_isolated_client(test_client, session, engine)

