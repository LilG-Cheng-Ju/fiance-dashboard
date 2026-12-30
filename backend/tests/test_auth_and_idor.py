"""Offline characterization tests for Firebase token auth and endpoint user scoping."""

import pytest
from fastapi.testclient import TestClient
from firebase_admin import auth as fb_auth
from firebase_admin.auth import InvalidIdTokenError
from sqlalchemy.orm import Session

from src import models
from src.core.time import app_today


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
            snapshot_date=app_today(),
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


def test_inactive_user_rejected_across_firebase_pat_and_dev_auth(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from collections.abc import Generator

    from main import create_app
    from src.config.settings import Settings
    from src.database import get_db
    from src.dependencies.auth import ALL_SCOPES, generate_personal_token

    db_session.add(
        models.User(
            uid="inactive-uid",
            email="inactive@example.com",
            role=models.UserRole.USER,
            is_active=False,
        )
    )
    db_session.add(
        models.User(
            uid="dev-inactive",
            email="dev@local.host",
            role=models.UserRole.OWNER,
            is_active=False,
        )
    )
    db_session.flush()
    plaintext, prefix, token_hash = generate_personal_token()
    db_session.add(
        models.ApiToken(
            user_id="inactive-uid",
            name="blocked-pat",
            token_prefix=prefix,
            token_hash=token_hash,
            scopes=list(ALL_SCOPES),
        )
    )
    db_session.commit()

    monkeypatch.setattr(
        fb_auth,
        "verify_id_token",
        lambda _tok: {"uid": "inactive-uid", "email": "inactive@example.com"},
    )

    dev_app = create_app(
        settings_override=Settings(
            app_env="DEV",
            dev_user_id="dev-inactive",
            rate_limit_enabled=False,
        )
    )

    def _override_db() -> Generator[Session, None, None]:
        yield db_session

    dev_app.dependency_overrides[get_db] = _override_db
    with TestClient(dev_app) as dev_client:
        assert (
            dev_client.get(
                "/api/users/me", headers={"Authorization": "Bearer fb-tok"}
            ).status_code
            == 403
        )
        assert (
            dev_client.get(
                "/api/assets/", headers={"Authorization": f"Bearer {plaintext}"}
            ).status_code
            == 403
        )
        assert (
            dev_client.get(
                "/api/users/me", headers={"Authorization": "Bearer dev-inactive"}
            ).status_code
            == 403
        )


def test_dev_user_id_bypass_rejected_in_prod(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """DEV_USER_ID must never bypass Firebase auth when APP_ENV=PROD."""
    from collections.abc import Generator

    from main import create_app
    from src.config.settings import Settings
    from src.database import get_db

    fb_calls: list[str] = []

    def _reject_token(token: str) -> dict[str, str]:
        fb_calls.append(token)
        raise InvalidIdTokenError("invalid id token")

    monkeypatch.setattr(fb_auth, "verify_id_token", _reject_token)

    prod_app = create_app(
        settings_override=Settings(
            app_env="PROD",
            dev_user_id="dev-local-user",
            rate_limit_enabled=False,
        )
    )

    def _override_db() -> Generator[Session, None, None]:
        yield db_session

    prod_app.dependency_overrides[get_db] = _override_db
    with TestClient(prod_app) as prod_client:
        resp = prod_client.get(
            "/api/users/me",
            headers={"Authorization": "Bearer dev-local-user"},
        )
        assert resp.status_code == 401

    assert fb_calls == ["dev-local-user"]
    assert (
        db_session.query(models.User).filter_by(uid="dev-local-user").first() is None
    )

