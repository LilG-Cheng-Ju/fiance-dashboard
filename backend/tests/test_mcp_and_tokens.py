"""Offline tests for Personal API Tokens, scope enforcement, /mcp, and /llms.txt."""

import json
from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from firebase_admin import auth as fb_auth
from firebase_admin.auth import InvalidIdTokenError
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import QueuePool, StaticPool

from main import create_app
from src import models
from src.config.settings import Settings, get_settings
from src.core.rate_limit import reset_rate_limiters
from src.core.time import utcnow
from src.database import Base, configure_sqlite_foreign_keys, get_db
from src.dependencies.auth import ALL_SCOPES, generate_personal_token
from src.services import market
from src.services.user_service import UserService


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


def _mcp_post(
    client: TestClient,
    headers: dict[str, str],
    payload: dict[str, Any],
) -> dict[str, Any]:
    resp = client.post(
        "/mcp",
        headers={
            **headers,
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        },
        json=payload,
    )
    assert resp.status_code == 200, resp.text
    body: dict[str, Any] = resp.json()
    return body


def _mcp_tool_call(
    client: TestClient,
    headers: dict[str, str],
    tool_name: str,
    arguments: dict[str, Any],
    *,
    req_id: int = 1,
) -> tuple[dict[str, Any], bool]:
    body = _mcp_post(
        client,
        headers,
        {
            "jsonrpc": "2.0",
            "id": req_id,
            "method": "tools/call",
            "params": {"name": tool_name, "arguments": arguments},
        },
    )
    assert "error" not in body, body
    result = body["result"]
    is_error = bool(result.get("isError", False))
    text = result["content"][0]["text"]
    if is_error:
        return {"error_text": text}, True
    parsed: dict[str, Any] | list[Any] = json.loads(text)
    if isinstance(parsed, list):
        return {"items": parsed}, False
    return parsed, False


def test_pat_crud_expiry_limit_throttling_and_user_deletion(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _app, session, engine = _build_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        def _verify_token(token: str) -> dict[str, str]:
            mapping = {
                "fb-alice": {"uid": "uid-alice", "email": "alice@example.com"},
                "fb-bob": {"uid": "uid-bob", "email": "bob@example.com"},
            }
            if token in mapping:
                return mapping[token]
            raise InvalidIdTokenError("unknown")

        monkeypatch.setattr(fb_auth, "verify_id_token", _verify_token)
        alice_hdrs = {"Authorization": "Bearer fb-alice"}
        bob_hdrs = {"Authorization": "Bearer fb-bob"}

        # Unauthenticated calls fail closed.
        assert client.get("/api/tokens").status_code == 401
        assert (
            client.post("/api/tokens", json={"name": "unauth"}).status_code == 401
        )

        # Validation checks on ApiTokenCreate.
        assert (
            client.post(
                "/api/tokens", headers=alice_hdrs, json={"name": "   "}
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/tokens",
                headers=alice_hdrs,
                json={"name": "Empty Scopes", "scopes": []},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/tokens",
                headers=alice_hdrs,
                json={"name": "Bad Scope", "scopes": ["admin:all"]},
            ).status_code
            == 422
        )
        past_iso = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
        assert (
            client.post(
                "/api/tokens",
                headers=alice_hdrs,
                json={"name": "Past Expiry", "expires_at": past_iso},
            ).status_code
            == 422
        )

        # Create PAT with duplicate scopes and timezone-aware future expiry.
        future_iso = (datetime.now(UTC) + timedelta(days=7)).isoformat()
        create_resp = client.post(
            "/api/tokens",
            headers=alice_hdrs,
            json={
                "name": "  Claude Desktop  ",
                "scopes": ["assets:read", "assets:read", "snapshots:read"],
                "expires_at": future_iso,
            },
        )
        assert create_resp.status_code == 201
        created = create_resp.json()
        assert created["name"] == "Claude Desktop"
        assert created["plaintext_token"].startswith("fd_pat_")
        assert created["token_prefix"] == created["plaintext_token"][:14]
        assert created["scopes"] == ["assets:read", "snapshots:read"]
        assert "token_hash" not in created
        assert created["revoked_at"] is None
        token_id = created["id"]
        plaintext = created["plaintext_token"]

        # List active tokens does not leak plaintext or hash.
        list_resp = client.get("/api/tokens", headers=alice_hdrs)
        assert list_resp.status_code == 200
        items = list_resp.json()
        assert len(items) == 1
        assert items[0]["id"] == token_id
        assert "plaintext_token" not in items[0]
        assert "token_hash" not in items[0]

        # PAT is rejected from human-only routes (/api/tokens and prompt-seen).
        pat_hdrs = {"Authorization": f"Bearer {plaintext}"}
        assert client.get("/api/tokens", headers=pat_hdrs).status_code == 403
        assert (
            client.post(
                "/api/tokens", headers=pat_hdrs, json={"name": "nested"}
            ).status_code
            == 403
        )
        assert (
            client.delete(f"/api/tokens/{token_id}", headers=pat_hdrs).status_code
            == 403
        )
        assert (
            client.post(
                "/api/users/me/mark-prompt-seen", headers=pat_hdrs
            ).status_code
            == 403
        )

        # PAT authenticates and updates last_used_at with >=300s throttling.
        assert client.get("/api/assets/", headers=pat_hdrs).status_code == 200
        db_tok = session.query(models.ApiToken).filter_by(id=token_id).one()
        first_used = db_tok.last_used_at
        assert first_used is not None

        assert client.get("/api/snapshots", headers=pat_hdrs).status_code == 200
        session.refresh(db_tok)
        assert db_tok.last_used_at == first_used

        stale_ts = utcnow() - timedelta(seconds=360)
        db_tok.last_used_at = stale_ts
        session.commit()
        assert client.get("/api/assets/", headers=pat_hdrs).status_code == 200
        session.refresh(db_tok)
        assert db_tok.last_used_at is not None
        assert db_tok.last_used_at > stale_ts

        # Cross-user revoke fails with 404.
        assert (
            client.delete(f"/api/tokens/{token_id}", headers=bob_hdrs).status_code
            == 404
        )

        # Revoke succeeds (204), removes from GET /api/tokens, and blocks PAT use.
        assert (
            client.delete(f"/api/tokens/{token_id}", headers=alice_hdrs).status_code
            == 204
        )
        assert client.get("/api/tokens", headers=alice_hdrs).json() == []
        assert (
            client.delete(f"/api/tokens/{token_id}", headers=alice_hdrs).status_code
            == 404
        )
        assert client.get("/api/assets/", headers=pat_hdrs).status_code == 401

        # Expired token fails with 401.
        expired_plain, expired_prefix, expired_hash = generate_personal_token()
        expired_token = models.ApiToken(
            user_id="uid-alice",
            name="Expired",
            token_prefix=expired_prefix,
            token_hash=expired_hash,
            scopes=list(ALL_SCOPES),
            expires_at=utcnow() - timedelta(minutes=1),
        )
        session.add(expired_token)
        session.commit()
        expired_resp = client.get(
            "/api/assets/", headers={"Authorization": f"Bearer {expired_plain}"}
        )
        assert expired_resp.status_code == 401
        assert "expired" in expired_resp.json()["detail"].lower()

        # Max 20 active (unrevoked & non-expired) PATs; expired PAT does not count.
        created_ids: list[str] = []
        for idx in range(20):
            r = client.post(
                "/api/tokens", headers=alice_hdrs, json={"name": f"Tok {idx}"}
            )
            assert r.status_code == 201
            created_ids.append(r.json()["id"])

        over_limit = client.post(
            "/api/tokens", headers=alice_hdrs, json={"name": "Tok 21"}
        )
        assert over_limit.status_code == 400

        # Revoking an active token frees a slot.
        assert (
            client.delete(
                f"/api/tokens/{created_ids[0]}", headers=alice_hdrs
            ).status_code
            == 204
        )
        replacement = client.post(
            "/api/tokens", headers=alice_hdrs, json={"name": "Tok Replacement"}
        )
        assert replacement.status_code == 201

        # UserService.delete_user cleans up ApiToken rows cleanly under FK checks.
        assert UserService.delete_user(session, "uid-alice") is True
        assert (
            session.query(models.ApiToken).filter_by(user_id="uid-alice").count()
            == 0
        )
    finally:
        _close_client(client, session, engine)


def test_rest_endpoint_scope_enforcement(monkeypatch: pytest.MonkeyPatch) -> None:
    client, _app, session, engine = _build_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        monkeypatch.setattr(
            fb_auth,
            "verify_id_token",
            lambda _tok: {"uid": "uid-scoped", "email": "scoped@example.com"},
        )
        fb_hdrs = {"Authorization": "Bearer fb-scoped"}

        # Seed one asset using Firebase session.
        asset_resp = client.post(
            "/api/assets/",
            headers=fb_hdrs,
            json={
                "name": "Checking",
                "asset_type": "CASH",
                "currency": "TWD",
                "initial_quantity": 1000.0,
                "initial_total_cost": 1000.0,
            },
        )
        assert asset_resp.status_code == 201
        asset_id = asset_resp.json()["id"]

        ro_tok = client.post(
            "/api/tokens",
            headers=fb_hdrs,
            json={"name": "Assets Read Only", "scopes": ["assets:read"]},
        )
        assert ro_tok.status_code == 201
        ro_hdrs = {"Authorization": f"Bearer {ro_tok.json()['plaintext_token']}"}

        assert client.get("/api/assets/", headers=ro_hdrs).status_code == 200
        assert (
            client.post(
                "/api/assets/",
                headers=ro_hdrs,
                json={
                    "name": "Blocked",
                    "asset_type": "CASH",
                    "currency": "TWD",
                    "initial_quantity": 10.0,
                    "initial_total_cost": 10.0,
                },
            ).status_code
            == 403
        )
        assert (
            client.patch(
                f"/api/assets/{asset_id}", headers=ro_hdrs, json={"name": "No"}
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

        tx_tok = client.post(
            "/api/tokens",
            headers=fb_hdrs,
            json={
                "name": "Tx + Snapshots",
                "scopes": ["transactions:read", "transactions:write", "snapshots:read"],
            },
        )
        assert tx_tok.status_code == 201
        tx_hdrs = {"Authorization": f"Bearer {tx_tok.json()['plaintext_token']}"}

        assert client.get("/api/assets/", headers=tx_hdrs).status_code == 403
        assert (
            client.get(
                f"/api/assets/{asset_id}/transactions", headers=tx_hdrs
            ).status_code
            == 200
        )
        tx_create = client.post(
            "/api/transactions",
            headers=tx_hdrs,
            json={
                "asset_id": asset_id,
                "transaction_type": "DEPOSIT",
                "amount": 500.0,
                "quantity_change": 500.0,
            },
        )
        assert tx_create.status_code == 200
        tx_id = tx_create.json()["id"]
        assert (
            client.delete(
                f"/api/transactions/{tx_id}", headers=tx_hdrs
            ).status_code
            == 200
        )
        assert client.get("/api/snapshots", headers=tx_hdrs).status_code == 200
    finally:
        _close_client(client, session, engine)


def test_remote_mcp_lifecycle_tools_scopes_and_idor(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _app, session, engine = _build_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        def _verify_token(token: str) -> dict[str, str]:
            if token == "fb-alice":
                return {"uid": "uid-alice", "email": "alice@example.com"}
            if token == "fb-bob":
                return {"uid": "uid-bob", "email": "bob@example.com"}
            raise InvalidIdTokenError("unknown")

        monkeypatch.setattr(fb_auth, "verify_id_token", _verify_token)
        alice_fb = {"Authorization": "Bearer fb-alice"}
        bob_fb = {"Authorization": "Bearer fb-bob"}

        # Mint full-scope PAT for Alice, read-only PAT for Alice, and full PAT for Bob.
        alice_full_resp = client.post(
            "/api/tokens", headers=alice_fb, json={"name": "Alice Full MCP"}
        )
        assert alice_full_resp.status_code == 201
        alice_pat = {
            "Authorization": f"Bearer {alice_full_resp.json()['plaintext_token']}"
        }

        alice_ro_resp = client.post(
            "/api/tokens",
            headers=alice_fb,
            json={"name": "Alice Read Only", "scopes": ["assets:read"]},
        )
        assert alice_ro_resp.status_code == 201
        alice_ro_pat = {
            "Authorization": f"Bearer {alice_ro_resp.json()['plaintext_token']}"
        }

        bob_full_resp = client.post(
            "/api/tokens", headers=bob_fb, json={"name": "Bob Full MCP"}
        )
        assert bob_full_resp.status_code == 201
        bob_pat = {
            "Authorization": f"Bearer {bob_full_resp.json()['plaintext_token']}"
        }

        # Missing / invalid / non-ASCII bearer tokens fail closed with 401.
        assert (
            client.post(
                "/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"}
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/mcp",
                headers={"Authorization": "Bearer fd_pat_invalid_token_value"},
                json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/mcp",
                headers={b"Authorization": "Bearer fd_pat_caf\xe9".encode()},
                json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
            ).status_code
            == 401
        )

        # Initialize handshake.
        init = _mcp_post(
            client,
            alice_pat,
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-03-26",
                    "capabilities": {},
                    "clientInfo": {"name": "pytest-mcp", "version": "1.0.0"},
                },
            },
        )
        assert init["result"]["serverInfo"]["name"] == "finance-dashboard"
        assert init["result"]["serverInfo"]["version"] == get_settings().app_version

        notif = client.post(
            "/mcp",
            headers={**alice_pat, "Content-Type": "application/json"},
            json={"jsonrpc": "2.0", "method": "notifications/initialized"},
        )
        assert notif.status_code == 202

        # tools/list returns all 13 expected tools.
        tools_body = _mcp_post(
            client, alice_pat, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}
        )
        tool_names = {t["name"] for t in tools_body["result"]["tools"]}
        expected_tools = {
            "get_portfolio_summary",
            "list_assets",
            "create_asset",
            "update_asset",
            "delete_asset",
            "list_snapshots",
            "capture_snapshot",
            "list_asset_transactions",
            "add_transaction",
            "delete_transaction",
            "get_stock_price",
            "get_exchange_rate",
            "get_user_profile",
        }
        assert tool_names == expected_tools

        # Create assets via MCP: TWD cash, USD stock funded from cash, excluded card,
        # and a stock that will be fully sold to verify include_archived filtering.
        cash, err = _mcp_tool_call(
            client,
            alice_pat,
            "create_asset",
            {
                "name": "TWD Main",
                "asset_type": "CASH",
                "currency": "TWD",
                "initial_quantity": 20000.0,
                "initial_total_cost": 20000.0,
            },
            req_id=3,
        )
        assert not err
        cash_id = cash["id"]

        aapl, err = _mcp_tool_call(
            client,
            alice_pat,
            "create_asset",
            {
                "name": "Apple",
                "asset_type": "STOCK",
                "currency": "USD",
                "symbol": "AAPL",
                "initial_quantity": 2.0,
                "initial_total_cost": 200.0,
                "region": "us",
                "note": "Core holding",
                "source_asset_id": cash_id,
                "source_amount": 6000.0,
                "exchange_rate": 30.0,
            },
            req_id=4,
        )
        assert not err
        aapl_id = aapl["id"]
        assert aapl["meta_data"]["region"] == "US"
        assert aapl["meta_data"]["note"] == "Core holding"

        card, err = _mcp_tool_call(
            client,
            alice_pat,
            "create_asset",
            {
                "name": "Travel Card",
                "asset_type": "CREDIT_CARD",
                "currency": "TWD",
                "initial_quantity": -1500.0,
                "initial_total_cost": -1500.0,
                "include_in_net_worth": False,
            },
            req_id=5,
        )
        assert not err
        assert card["book_value"] == -1500.0

        temp_stock, err = _mcp_tool_call(
            client,
            alice_pat,
            "create_asset",
            {
                "name": "Short Trade",
                "asset_type": "STOCK",
                "currency": "TWD",
                "symbol": "2330",
                "initial_quantity": 1.0,
                "initial_total_cost": 500.0,
                "region": "TW",
            },
            req_id=6,
        )
        assert not err
        temp_id = temp_stock["id"]

        # Update asset via MCP.
        updated_aapl, err = _mcp_tool_call(
            client,
            alice_pat,
            "update_asset",
            {"asset_id": aapl_id, "name": "Apple Inc."},
            req_id=7,
        )
        assert not err
        assert updated_aapl["name"] == "Apple Inc."

        # Add BUY transaction on AAPL and SELL-all on Short Trade (archives it).
        buy_tx, err = _mcp_tool_call(
            client,
            alice_pat,
            "add_transaction",
            {
                "asset_id": aapl_id,
                "transaction_type": "BUY",
                "amount": -200.0,
                "quantity_change": 2.0,
                "price_at_transaction": 100.0,
                "exchange_rate": 30.0,
                "source_asset_id": cash_id,
                "source_amount": 6000.0,
                "source_currency": "TWD",
                "note": "DCA buy",
                "transaction_date": "2026-02-10",
            },
            req_id=8,
        )
        assert not err
        assert buy_tx["balance_after"] == 400.0
        assert buy_tx["transaction_date"].startswith("2026-02-10")

        sell_tx, err = _mcp_tool_call(
            client,
            alice_pat,
            "add_transaction",
            {
                "asset_id": temp_id,
                "transaction_type": "SELL",
                "amount": 650.0,
                "quantity_change": -1.0,
                "price_at_transaction": 650.0,
            },
            req_id=9,
        )
        assert not err
        assert sell_tx["realized_pnl"] == 150.0

        # list_asset_transactions verifies genesis + buy transactions.
        tx_list, err = _mcp_tool_call(
            client,
            alice_pat,
            "list_asset_transactions",
            {"asset_id": aapl_id, "limit": 10},
            req_id=10,
        )
        assert not err
        assert len(tx_list["items"]) == 2
        assert {t["transaction_type"] for t in tx_list["items"]} == {
            "INITIAL",
            "BUY",
        }

        # list_assets hides archived by default and supports asset_type filtering.
        active_assets, err = _mcp_tool_call(
            client, alice_pat, "list_assets", {}, req_id=11
        )
        assert not err
        assert {a["name"] for a in active_assets["items"]} == {
            "TWD Main",
            "Apple Inc.",
            "Travel Card",
        }

        all_stocks, err = _mcp_tool_call(
            client,
            alice_pat,
            "list_assets",
            {"asset_type": "STOCK", "include_archived": True},
            req_id=12,
        )
        assert not err
        assert {a["name"] for a in all_stocks["items"]} == {
            "Apple Inc.",
            "Short Trade",
        }

        # get_portfolio_summary with monkeypatched live quotes & FX.
        monkeypatch.setattr(
            market,
            "get_stock_data",
            lambda ticker, region="US": {
                "symbol": f"{ticker}-{region}",
                "price": 150.0,
                "currency": "USD",
            },
        )
        monkeypatch.setattr(
            market,
            "get_exchange_rate",
            lambda from_curr, to_curr: (
                30.0 if (from_curr, to_curr) == ("USD", "TWD") else 1.0
            ),
        )

        # Cash = 20000 - 6000 - 6000 = 8000 TWD.
        # AAPL = 4 shares * 150 USD * 30 = 18000 TWD.
        # Travel Card = -1500 TWD (excluded from net worth, included in breakdown).
        summary, err = _mcp_tool_call(
            client,
            alice_pat,
            "get_portfolio_summary",
            {"base_currency": "TWD", "include_live_prices": True},
            req_id=13,
        )
        assert not err
        assert summary["base_currency"] == "TWD"
        assert type(summary["total_net_worth"]) is float
        assert summary["total_net_worth"] == 26000.0
        assert summary["breakdown_by_type"] == {
            "CASH": 8000.0,
            "STOCK": 18000.0,
            "CREDIT_CARD": -1500.0,
        }
        assert all(type(v) is float for v in summary["breakdown_by_type"].values())
        assert summary["asset_count"] == 3
        aapl_entry = next(a for a in summary["assets"] if a["id"] == aapl_id)
        assert aapl_entry["price_source"] == "live"
        for num_field in (
            "quantity",
            "average_cost",
            "book_value",
            "price_used",
            "native_value",
            "fx_rate_to_base",
            "base_value",
        ):
            assert type(aapl_entry[num_field]) is float

        # Invalid BUY/SELL signs are rejected by add_transaction.
        _bad_buy, bad_buy_err = _mcp_tool_call(
            client,
            alice_pat,
            "add_transaction",
            {
                "asset_id": aapl_id,
                "transaction_type": "BUY",
                "amount": 100.0,
                "quantity_change": 1.0,
            },
            req_id=130,
        )
        assert bad_buy_err is True

        # Offline stock quote with live FX -> falls back to average_cost with real FX.
        def _offline_market(*_args: object, **_kwargs: object) -> Any:
            raise ValueError("offline")

        monkeypatch.setattr(market, "get_stock_data", _offline_market)

        quote_fallback_summary, err = _mcp_tool_call(
            client,
            alice_pat,
            "get_portfolio_summary",
            {"base_currency": "TWD", "include_live_prices": True},
            req_id=14,
        )
        assert not err
        # Cash 8000 + AAPL (4 * avg_cost 100 * FX 30.0) = 20000.0
        assert quote_fallback_summary["total_net_worth"] == 20000.0
        aapl_offline = next(
            a for a in quote_fallback_summary["assets"] if a["id"] == aapl_id
        )
        assert aapl_offline["price_source"] == "average_cost"
        assert aapl_offline["fx_rate_to_base"] == 30.0

        # Offline FX fails closed on get_portfolio_summary (never falls back to 1.0).
        monkeypatch.setattr(market, "get_exchange_rate", _offline_market)

        _summary_err, err = _mcp_tool_call(
            client,
            alice_pat,
            "get_portfolio_summary",
            {"base_currency": "TWD", "include_live_prices": True},
            req_id=140,
        )
        assert err is True

        # capture_snapshot fails closed when FX lookup is offline (no 1:1 fallback).
        _snap_err, err = _mcp_tool_call(
            client,
            alice_pat,
            "capture_snapshot",
            {"snapshot_date": "2026-04-15"},
            req_id=15,
        )
        assert err is True

        # With FX restored (30.0), capture_snapshot uses average_cost when quotes fail.
        monkeypatch.setattr(
            market,
            "get_exchange_rate",
            lambda from_curr, to_curr: (
                30.0 if (from_curr, to_curr) == ("USD", "TWD") else 1.0
            ),
        )
        snap, err = _mcp_tool_call(
            client,
            alice_pat,
            "capture_snapshot",
            {"snapshot_date": "2026-04-15"},
            req_id=16,
        )
        assert not err
        assert snap["snapshot_date"] == "2026-04-15"
        # Cash 8000 + AAPL (4 * avg_cost 100 * FX 30.0) = 20000.0
        assert snap["total_net_worth"] == 20000.0

        snaps, err = _mcp_tool_call(
            client,
            alice_pat,
            "list_snapshots",
            {"start_date": "2026-04-01", "end_date": "2026-04-30"},
            req_id=17,
        )
        assert not err
        assert len(snaps["items"]) == 1
        assert snaps["items"][0]["total_net_worth"] == 20000.0

        # Insufficient scope on MCP returns JSON-RPC -32003.
        ro_ok, err = _mcp_tool_call(
            client, alice_ro_pat, "list_assets", {}, req_id=17
        )
        assert not err
        assert len(ro_ok["items"]) == 3

        for idx, (tool_name, args) in enumerate(
            (
                (
                    "create_asset",
                    {
                        "name": "Blocked",
                        "asset_type": "CASH",
                        "currency": "TWD",
                    },
                ),
                ("update_asset", {"asset_id": aapl_id, "name": "Blocked"}),
                ("capture_snapshot", {}),
                ("list_snapshots", {}),
                ("list_asset_transactions", {"asset_id": aapl_id}),
                (
                    "add_transaction",
                    {
                        "asset_id": cash_id,
                        "transaction_type": "DEPOSIT",
                        "amount": 100.0,
                    },
                ),
            ),
            start=18,
        ):
            denied_body = _mcp_post(
                client,
                alice_ro_pat,
                {
                    "jsonrpc": "2.0",
                    "id": idx,
                    "method": "tools/call",
                    "params": {"name": tool_name, "arguments": args},
                },
            )
            assert denied_body["error"]["code"] == -32003

        # Cross-user IDOR isolation via MCP.
        bob_assets, err = _mcp_tool_call(
            client, bob_pat, "list_assets", {"include_archived": True}, req_id=30
        )
        assert not err
        assert bob_assets["items"] == []

        bob_snaps, err = _mcp_tool_call(
            client,
            bob_pat,
            "list_snapshots",
            {"start_date": "2026-04-01", "end_date": "2026-04-30"},
            req_id=31,
        )
        assert not err
        assert bob_snaps["items"] == []

        _res, upd_err = _mcp_tool_call(
            client,
            bob_pat,
            "update_asset",
            {"asset_id": aapl_id, "name": "Hijacked"},
            req_id=32,
        )
        assert upd_err is True

        _res, tx_read_err = _mcp_tool_call(
            client,
            bob_pat,
            "list_asset_transactions",
            {"asset_id": aapl_id},
            req_id=33,
        )
        assert tx_read_err is True

        _res, tx_write_err = _mcp_tool_call(
            client,
            bob_pat,
            "add_transaction",
            {
                "asset_id": cash_id,
                "transaction_type": "WITHDRAW",
                "amount": -5000.0,
                "quantity_change": -5000.0,
            },
            req_id=34,
        )
        assert tx_write_err is True

        _res, fund_err = _mcp_tool_call(
            client,
            bob_pat,
            "create_asset",
            {
                "name": "Stolen Funded",
                "asset_type": "CASH",
                "currency": "TWD",
                "initial_quantity": 1000.0,
                "initial_total_cost": 1000.0,
                "source_asset_id": cash_id,
                "source_amount": 1000.0,
            },
            req_id=35,
        )
        assert fund_err is True

        # Verify Alice's cash balance remained untouched after Bob's IDOR attempts.
        alice_cash_db = session.query(models.Asset).filter_by(id=cash_id).one()
        assert alice_cash_db.book_value == 8000.0

        # Revoking Alice's PAT immediately blocks /mcp.
        assert (
            client.delete(
                f"/api/tokens/{alice_full_resp.json()['id']}", headers=alice_fb
            ).status_code
            == 204
        )
        assert (
            client.post(
                "/mcp",
                headers=alice_pat,
                json={"jsonrpc": "2.0", "id": 36, "method": "tools/list"},
            ).status_code
            == 401
        )
    finally:
        _close_client(client, session, engine)


def test_mcp_ephemeral_fallback_without_lifespan_and_llms_txt_and_cors() -> None:
    client, _app, session, engine = _build_client(
        Settings(
            app_env="DEV",
            dev_user_id="dev-local-user",
            rate_limit_enabled=False,
        ),
        enter_lifespan=False,
    )
    try:
        # /llms.txt is public and documents /mcp, fd_pat_ auth, and all 8 tools.
        llms_resp = client.get(
            "/llms.txt", headers={"X-Forwarded-Proto": "https"}
        )
        assert llms_resp.status_code == 200
        assert llms_resp.headers["content-type"].startswith("text/plain")
        assert "https://" in llms_resp.text
        assert "/mcp" in llms_resp.text
        assert "fd_pat_" in llms_resp.text
        for tool_name in (
            "get_portfolio_summary",
            "list_assets",
            "create_asset",
            "update_asset",
            "list_snapshots",
            "capture_snapshot",
            "list_asset_transactions",
            "add_transaction",
        ):
            assert tool_name in llms_resp.text

        # Ephemeral StreamableHTTPSessionManager works even if lifespan was skipped.
        dev_hdrs = {"Authorization": "Bearer dev-local-user"}
        init = _mcp_post(
            client,
            dev_hdrs,
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-03-26",
                    "capabilities": {},
                    "clientInfo": {"name": "ephemeral", "version": "1.0.0"},
                },
            },
        )
        assert init["result"]["serverInfo"]["name"] == "finance-dashboard"

        # CORS preflight permits Mcp-Session-Id and Mcp-Protocol-Version headers.
        preflight = client.options(
            "/mcp",
            headers={
                "Origin": "http://localhost:4200",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": (
                    "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version"
                ),
            },
        )
        assert preflight.status_code == 204
        assert preflight.headers.get("access-control-allow-origin") == "*"
        assert "access-control-allow-credentials" not in preflight.headers
        allow_hdrs = preflight.headers.get("access-control-allow-headers", "").lower()
        assert "mcp-session-id" in allow_hdrs
        assert "mcp-protocol-version" in allow_hdrs
    finally:
        _close_client(client, session, engine, entered_lifespan=False)


def test_gpt_openapi_schema_new_mcp_tools_annotations_and_rate_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _app, session, engine = _build_client(
        Settings(
            app_env="PROD",
            rate_limit_enabled=True,
            rate_limit_market_per_min=1,
        )
    )
    try:
        # 1. /gpt-openapi.json is public and active even in PROD, pruned, <=30 ops.
        assert client.get("/openapi.json").status_code == 404
        gpt_resp = client.get(
            "/gpt-openapi.json", headers={"X-Forwarded-Proto": "https"}
        )
        assert gpt_resp.status_code == 200
        spec = gpt_resp.json()
        assert spec["servers"][0]["url"].startswith("https://")
        assert "HTTPBearer" in spec["components"]["securitySchemes"]

        paths = spec["paths"]
        assert "/api/assets/" in paths
        assert "/api/transactions" in paths
        assert "/api/snapshots" in paths
        assert "/api/users/me" in paths
        assert "/api/market/stock/{ticker}" in paths
        for forbidden in (
            "/api/tokens",
            "/api/snapshots/capture-all",
            "/api/users",
            "/api/users/{uid}/role",
            "/api/users/{uid}/status",
            "/api/users/me/mark-prompt-seen",
            "/api/friend-codes/redeem",
        ):
            assert forbidden not in paths

        http_methods = {"get", "post", "patch", "put", "delete"}
        op_count = sum(
            1
            for item in paths.values()
            for method in item
            if method.lower() in http_methods
        )
        assert 1 <= op_count <= 30
        schemas_dict = spec["components"]["schemas"]
        assert "ApiTokenCreate" not in schemas_dict
        assert "FriendCodeCreate" not in schemas_dict
        assert "UserStatusUpdate" not in schemas_dict

        # 2. Mint a full-access PAT and verify 13 MCP tools + ToolAnnotations.
        user = UserService.create_user(
            session, "mcp-u1", "mcpu1@example.com", models.UserRole.USER
        )
        plaintext, prefix, token_hash = generate_personal_token()
        session.add(
            models.ApiToken(
                user_id=user.uid,
                name="mcp-full",
                token_prefix=prefix,
                token_hash=token_hash,
                scopes=list(ALL_SCOPES),
            )
        )
        session.commit()
        pat_hdrs = {"Authorization": f"Bearer {plaintext}"}

        tools_list = _mcp_post(
            client,
            pat_hdrs,
            {"jsonrpc": "2.0", "id": 100, "method": "tools/list"},
        )
        tools_by_name = {
            t["name"]: t for t in tools_list["result"]["tools"]
        }
        assert len(tools_by_name) == 13
        assert tools_by_name["get_user_profile"]["annotations"]["readOnlyHint"] is True
        assert tools_by_name["delete_asset"]["annotations"]["destructiveHint"] is True
        assert (
            tools_by_name["delete_transaction"]["annotations"]["destructiveHint"]
            is True
        )

        # 3. Test new MCP tools: get_user_profile, update_asset(region/note), deletes.
        profile_res, profile_err = _mcp_tool_call(
            client, pat_hdrs, "get_user_profile", {}, req_id=101
        )
        assert profile_err is False
        assert profile_res["uid"] == "mcp-u1"

        created_asset, _ = _mcp_tool_call(
            client,
            pat_hdrs,
            "create_asset",
            {
                "name": "TSMC",
                "asset_type": "STOCK",
                "currency": "TWD",
                "symbol": "2330",
                "initial_quantity": 10.0,
                "initial_total_cost": 10000.0,
                "region": "TW",
            },
            req_id=102,
        )
        asset_id = created_asset["id"]

        updated_asset, update_err = _mcp_tool_call(
            client,
            pat_hdrs,
            "update_asset",
            {"asset_id": asset_id, "region": "US", "note": "long term"},
            req_id=103,
        )
        assert update_err is False
        assert updated_asset["meta_data"]["region"] == "US"
        assert updated_asset["meta_data"]["note"] == "long term"

        tx_list, _ = _mcp_tool_call(
            client,
            pat_hdrs,
            "list_asset_transactions",
            {"asset_id": asset_id},
            req_id=104,
        )
        tx_id = tx_list["items"][0]["id"]
        del_tx_res, del_tx_err = _mcp_tool_call(
            client,
            pat_hdrs,
            "delete_transaction",
            {"transaction_id": tx_id},
            req_id=105,
        )
        assert del_tx_err is False
        assert del_tx_res["deleted_transaction_id"] == tx_id

        del_asset_res, del_asset_err = _mcp_tool_call(
            client, pat_hdrs, "delete_asset", {"asset_id": asset_id}, req_id=106
        )
        assert del_asset_err is False
        assert del_asset_res["deleted_asset_id"] == asset_id

        # 4. Market MCP tools + per-user rate limit (limit=1 -> second call fails).
        monkeypatch.setattr(
            market,
            "get_stock_data",
            lambda ticker, region="US": {
                "symbol": f"{ticker}.{region}",
                "price": 123.45,
                "currency": "USD",
            },
        )
        monkeypatch.setattr(
            market,
            "get_exchange_rate",
            lambda from_curr, to_curr: 31.5,
        )
        quote_res, quote_err = _mcp_tool_call(
            client,
            pat_hdrs,
            "get_stock_price",
            {"ticker": "AAPL", "region": "US"},
            req_id=107,
        )
        assert quote_err is False
        assert quote_res["price"] == 123.45

        rate_res, rate_err = _mcp_tool_call(
            client,
            pat_hdrs,
            "get_exchange_rate",
            {"from_currency": "USD", "to_currency": "TWD"},
            req_id=108,
        )
        assert rate_err is True
        assert "Rate limit exceeded" in rate_res["error_text"]
    finally:
        _close_client(client, session, engine)


def test_mcp_parallel_tool_calls_use_isolated_thread_sessions(
    tmp_path: Path,
) -> None:
    from concurrent.futures import ThreadPoolExecutor

    reset_rate_limiters()
    db_file = tmp_path / "parallel_mcp.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    configure_sqlite_foreign_keys(engine)
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    def _per_request_db() -> Generator[Session, None, None]:
        with session_factory() as req_session:
            yield req_session

    app = create_app(
        settings_override=Settings(
            app_env="DEV",
            dev_user_id="dev-parallel-user",
            rate_limit_enabled=False,
        )
    )
    app.dependency_overrides[get_db] = _per_request_db

    with TestClient(app) as client:
        dev_hdrs = {"Authorization": "Bearer dev-parallel-user"}
        created, err = _mcp_tool_call(
            client,
            dev_hdrs,
            "create_asset",
            {
                "name": "Concurrent Cash",
                "asset_type": "CASH",
                "currency": "TWD",
                "initial_quantity": 5000.0,
                "initial_total_cost": 5000.0,
            },
            req_id=200,
        )
        assert not err
        asset_id = created["id"]

        def _worker(step: int) -> tuple[dict[str, Any], bool]:
            if step % 2 == 0:
                return _mcp_tool_call(
                    client, dev_hdrs, "list_assets", {}, req_id=300 + step
                )
            return _mcp_tool_call(
                client,
                dev_hdrs,
                "delete_asset",
                {"asset_id": 999999 + step},
                req_id=300 + step,
            )

        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(_worker, range(8)))

        for idx, (payload, is_err) in enumerate(results):
            if idx % 2 == 0:
                assert not is_err
                assert any(item["id"] == asset_id for item in payload["items"])
            else:
                assert is_err is True

    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    reset_rate_limiters()


def test_mcp_releases_auth_db_before_tool_dispatch_and_market_calls(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import src.mcp as mcp_pkg
    from src.services.asset_service import AssetService

    reset_rate_limiters()
    db_file = tmp_path / "single_conn_mcp.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
        poolclass=QueuePool,
        pool_size=1,
        max_overflow=0,
        pool_timeout=2,
    )
    assert isinstance(engine.pool, QueuePool)
    pool = engine.pool
    configure_sqlite_foreign_keys(engine)
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    def _per_request_db() -> Generator[Session, None, None]:
        with session_factory() as req_session:
            yield req_session

    with session_factory() as seed_db:
        UserService.create_user(
            seed_db, "pool-u1", "pool@example.com", models.UserRole.USER
        )
        from src import schemas

        AssetService.create_asset(
            seed_db,
            schemas.AssetCreate(
                name="Pool Cash",
                asset_type=models.AssetType.CASH,
                currency="TWD",
                initial_quantity=1000.0,
                initial_total_cost=1000.0,
            ),
            "pool-u1",
        )
        plaintext, prefix, token_hash = generate_personal_token()
        seed_db.add(
            models.ApiToken(
                user_id="pool-u1",
                name="pool-mcp",
                token_prefix=prefix,
                token_hash=token_hash,
                scopes=list(ALL_SCOPES),
            )
        )
        seed_db.commit()

    checkedout_before_dispatch: list[int] = []
    checkedout_during_market: list[int] = []
    orig_dispatch = mcp_pkg.dispatch_stateless_mcp

    async def _spied_dispatch(request: Request) -> Any:
        checkedout_before_dispatch.append(pool.checkedout())
        return await orig_dispatch(request)

    def _spied_stock_data(ticker: str, region: str = "US") -> dict[str, Any]:
        checkedout_during_market.append(pool.checkedout())
        return {"symbol": f"{ticker}.{region}", "price": 123.45, "currency": "USD"}

    monkeypatch.setattr(mcp_pkg, "dispatch_stateless_mcp", _spied_dispatch)
    monkeypatch.setattr(market, "get_stock_data", _spied_stock_data)

    app = create_app(
        settings_override=Settings(
            app_env="PROD",
            rate_limit_enabled=False,
        )
    )
    app.dependency_overrides[get_db] = _per_request_db

    try:
        with TestClient(app) as client:
            pat_hdrs = {"Authorization": f"Bearer {plaintext}"}

            assets_res, assets_err = _mcp_tool_call(
                client, pat_hdrs, "list_assets", {}, req_id=1
            )
            assert not assets_err
            assert len(assets_res["items"]) == 1
            assert assets_res["items"][0]["name"] == "Pool Cash"
            assert pool.checkedout() == 0

            quote_res, quote_err = _mcp_tool_call(
                client,
                pat_hdrs,
                "get_stock_price",
                {"ticker": "AAPL", "region": "US"},
                req_id=2,
            )
            assert not quote_err
            assert quote_res["price"] == 123.45
            assert pool.checkedout() == 0

        assert checkedout_before_dispatch == [0, 0]
        assert checkedout_during_market == [0]
    finally:
        Base.metadata.drop_all(bind=engine)
        engine.dispose()
        reset_rate_limiters()


def test_expired_pats_excluded_from_quota_and_remain_listable_and_revocable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Expired unrevoked PATs do not consume quota, stay listed, and can be revoked."""
    client, _app, session, engine = _build_client(
        Settings(app_env="PROD", rate_limit_enabled=False)
    )
    try:
        monkeypatch.setattr(
            fb_auth,
            "verify_id_token",
            lambda _tok: {"uid": "uid-quota", "email": "quota@example.com"},
        )
        hdrs = {"Authorization": "Bearer fb-quota"}
        # Provision user via authenticated endpoint.
        assert client.get("/api/tokens", headers=hdrs).status_code == 200

        now = utcnow()
        expired_ids: list[str] = []

        # Seed 20 unrevoked PATs: 10 never-expiring, 9 future-expiring, 1 expired.
        for idx in range(10):
            _, prefix, token_hash = generate_personal_token()
            session.add(
                models.ApiToken(
                    user_id="uid-quota",
                    name=f"Never {idx}",
                    token_prefix=prefix,
                    token_hash=token_hash,
                    scopes=list(ALL_SCOPES),
                    expires_at=None,
                )
            )
        for idx in range(9):
            _, prefix, token_hash = generate_personal_token()
            session.add(
                models.ApiToken(
                    user_id="uid-quota",
                    name=f"Future {idx}",
                    token_prefix=prefix,
                    token_hash=token_hash,
                    scopes=list(ALL_SCOPES),
                    expires_at=now + timedelta(days=30),
                )
            )
        _, exp_prefix, exp_hash = generate_personal_token()
        expired_pat = models.ApiToken(
            user_id="uid-quota",
            name="Expired Cleanup",
            token_prefix=exp_prefix,
            token_hash=exp_hash,
            scopes=list(ALL_SCOPES),
            expires_at=now - timedelta(minutes=5),
        )
        session.add(expired_pat)
        session.commit()
        expired_ids.append(expired_pat.id)

        # 20 unrevoked rows exist, but only 19 are active -> 20th active succeeds.
        created = client.post(
            "/api/tokens",
            headers=hdrs,
            json={
                "name": "Active 20th",
                "expires_at": (now + timedelta(days=90)).isoformat(),
            },
        )
        assert created.status_code == 201
        active_20th_id = created.json()["id"]

        # 21st active token is rejected with 400 (20 active = 10 never + 10 future).
        blocked = client.post(
            "/api/tokens",
            headers=hdrs,
            json={"name": "Active 21st"},
        )
        assert blocked.status_code == 400
        assert "20" in blocked.json()["detail"]

        # GET /api/tokens still lists the expired unrevoked PAT with expires_at.
        listed = client.get("/api/tokens", headers=hdrs)
        assert listed.status_code == 200
        items = listed.json()
        assert len(items) == 21
        expired_item = next(
            (item for item in items if item["id"] == expired_ids[0]), None
        )
        assert expired_item is not None
        assert expired_item["name"] == "Expired Cleanup"
        assert expired_item["expires_at"] is not None
        assert expired_item["revoked_at"] is None

        # Expired unrevoked PAT can be revoked (204) and removed from list.
        revoke_exp = client.delete(f"/api/tokens/{expired_ids[0]}", headers=hdrs)
        assert revoke_exp.status_code == 204
        listed_after_exp = client.get("/api/tokens", headers=hdrs).json()
        assert len(listed_after_exp) == 20
        assert all(item["id"] != expired_ids[0] for item in listed_after_exp)

        # Revoking an expired PAT does not free an active quota slot (still 20 active).
        still_blocked = client.post(
            "/api/tokens",
            headers=hdrs,
            json={"name": "Still Blocked"},
        )
        assert still_blocked.status_code == 400

        # Expiring one of the 20 active tokens immediately frees a quota slot.
        active_row = session.get(models.ApiToken, active_20th_id)
        assert active_row is not None
        active_row.expires_at = utcnow() - timedelta(seconds=1)
        session.commit()

        after_expiry = client.post(
            "/api/tokens",
            headers=hdrs,
            json={"name": "After Expiry Replacement"},
        )
        assert after_expiry.status_code == 201
    finally:
        _close_client(client, session, engine)
