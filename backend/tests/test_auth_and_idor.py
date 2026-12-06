"""Offline characterization tests for Firebase token auth and endpoint user scoping."""

from datetime import date

import pytest
from fastapi.testclient import TestClient
from firebase_admin import auth as fb_auth
from firebase_admin.auth import InvalidIdTokenError
from sqlalchemy.orm import Session

from src import models


def test_protected_routes_reject_unauthenticated_requests(client: TestClient) -> None:
    assets_resp = client.get("/api/assets/")
    snapshots_resp = client.get("/api/snapshots")
    me_resp = client.get("/api/users/me")

    assert assets_resp.status_code in (401, 403)
    assert snapshots_resp.status_code in (401, 403)
    assert me_resp.status_code in (401, 403)


def test_invalid_firebase_token_returns_401(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _reject_token(_token: str) -> dict[str, str]:
        raise InvalidIdTokenError("token invalid")

    monkeypatch.setattr(fb_auth, "verify_id_token", _reject_token)

    resp = client.get("/api/users/me", headers={"Authorization": "Bearer bad-token"})
    assert resp.status_code == 401


def test_valid_firebase_token_provisions_user_and_isolates_assets_and_snapshots(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _verify_token(token: str) -> dict[str, str]:
        if token == "token-alice":
            return {"uid": "uid-alice", "email": "alice@example.com"}
        if token == "token-bob":
            return {"uid": "uid-bob", "email": "bob@example.com"}
        raise InvalidIdTokenError("unknown token")

    monkeypatch.setattr(fb_auth, "verify_id_token", _verify_token)

    alice_me = client.get(
        "/api/users/me", headers={"Authorization": "Bearer token-alice"}
    )
    assert alice_me.status_code == 200
    assert alice_me.json()["uid"] == "uid-alice"
    assert alice_me.json()["role"] == "USER"

    create_resp = client.post(
        "/api/assets/",
        headers={"Authorization": "Bearer token-alice"},
        json={
            "name": "Alice TWD",
            "asset_type": "CASH",
            "currency": "TWD",
            "initial_quantity": 2500.0,
            "initial_total_cost": 2500.0,
        },
    )
    assert create_resp.status_code == 201
    alice_asset_id = create_resp.json()["id"]

    db_session.add(
        models.AssetSnapshot(
            user_id="uid-alice",
            snapshot_date=date.today(),
            total_net_worth=2500.0,
            breakdown={"CASH": 2500.0},
        )
    )
    db_session.commit()

    bob_assets = client.get(
        "/api/assets/", headers={"Authorization": "Bearer token-bob"}
    )
    assert bob_assets.status_code == 200
    assert bob_assets.json() == []

    bob_snapshots = client.get(
        "/api/snapshots", headers={"Authorization": "Bearer token-bob"}
    )
    assert bob_snapshots.status_code == 200
    assert bob_snapshots.json() == []

    bob_patch = client.patch(
        f"/api/assets/{alice_asset_id}",
        headers={"Authorization": "Bearer token-bob"},
        json={"name": "Stolen"},
    )
    assert bob_patch.status_code == 404
