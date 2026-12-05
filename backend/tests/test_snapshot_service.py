"""Offline characterization tests for SnapshotService daily net-worth rollup."""

from datetime import date

import pytest
from sqlalchemy.orm import Session

from src import models
from src.services import market
from src.services.snapshot_service import SnapshotService


def _seed_user(db: Session, uid: str = "snap-user") -> models.User:
    user = models.User(uid=uid, email=f"{uid}@example.com", role=models.UserRole.USER)
    db.add(user)
    db.commit()
    return user


def test_snapshot_computes_net_worth_breakdown_and_upserts(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _seed_user(db_session)
    db_session.add_all(
        [
            models.Asset(
                name="TWD Checking",
                user_id="snap-user",
                asset_type=models.AssetType.CASH,
                status=models.AssetStatus.ACTIVE,
                include_in_net_worth=True,
                quantity=10000.0,
                book_value=10000.0,
                average_cost=1.0,
                currency="TWD",
            ),
            models.Asset(
                name="Apple",
                user_id="snap-user",
                asset_type=models.AssetType.STOCK,
                status=models.AssetStatus.ACTIVE,
                include_in_net_worth=True,
                quantity=2.0,
                book_value=200.0,
                average_cost=100.0,
                currency="USD",
                symbol="AAPL",
                meta_data={"region": "US"},
            ),
            models.Asset(
                name="Card Debt",
                user_id="snap-user",
                asset_type=models.AssetType.CREDIT_CARD,
                status=models.AssetStatus.ACTIVE,
                include_in_net_worth=False,
                quantity=-3000.0,
                book_value=-3000.0,
                average_cost=1.0,
                currency="TWD",
            ),
            models.Asset(
                name="Excluded Savings",
                user_id="snap-user",
                asset_type=models.AssetType.CASH,
                status=models.AssetStatus.ACTIVE,
                include_in_net_worth=False,
                quantity=50000.0,
                book_value=50000.0,
                average_cost=1.0,
                currency="TWD",
            ),
            models.Asset(
                name="Sold Stock",
                user_id="snap-user",
                asset_type=models.AssetType.STOCK,
                status=models.AssetStatus.ARCHIVED,
                include_in_net_worth=True,
                quantity=99.0,
                book_value=9900.0,
                average_cost=100.0,
                currency="TWD",
                symbol="2330",
            ),
        ]
    )
    db_session.commit()

    monkeypatch.setattr(
        market,
        "get_stock_data",
        lambda ticker, region="US": {
            "symbol": ticker,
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

    target = date(2026, 3, 15)
    net_worth = SnapshotService.create_daily_snapshot(db_session, "snap-user", target)

    # TWD Checking (10000) + 2 * 150 USD * 30 TWD/USD (9000) = 19000.
    assert net_worth == 19000.0

    row = (
        db_session.query(models.AssetSnapshot)
        .filter(
            models.AssetSnapshot.user_id == "snap-user",
            models.AssetSnapshot.snapshot_date == target,
        )
        .one()
    )
    assert row.total_net_worth == 19000.0
    assert row.breakdown == {
        "CASH": 10000.0,
        "STOCK": 9000.0,
        "CREDIT_CARD": -3000.0,
    }

    # Re-running the same date updates the existing row instead of duplicating it.
    monkeypatch.setattr(
        market,
        "get_stock_data",
        lambda ticker, region="US": {
            "symbol": ticker,
            "price": 200.0,
            "currency": "USD",
        },
    )
    updated_worth = SnapshotService.create_daily_snapshot(
        db_session, "snap-user", target
    )
    assert updated_worth == 22000.0
    assert db_session.query(models.AssetSnapshot).count() == 1


def test_snapshot_falls_back_to_average_cost_and_unit_fx_on_market_errors(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _seed_user(db_session, "fallback-user")
    db_session.add(
        models.Asset(
            name="Fallback Stock",
            user_id="fallback-user",
            asset_type=models.AssetType.STOCK,
            status=models.AssetStatus.ACTIVE,
            include_in_net_worth=True,
            quantity=3.0,
            book_value=300.0,
            average_cost=100.0,
            currency="USD",
            symbol="ERR",
        )
    )
    db_session.commit()

    def _raise_market_error(*args: object, **kwargs: object) -> dict[str, object]:
        raise ValueError("market offline")

    def _raise_fx_error(*args: object, **kwargs: object) -> float:
        raise ValueError("fx offline")

    monkeypatch.setattr(market, "get_stock_data", _raise_market_error)
    monkeypatch.setattr(market, "get_exchange_rate", _raise_fx_error)

    net_worth = SnapshotService.create_daily_snapshot(
        db_session, "fallback-user", date(2026, 3, 16)
    )
    # 3 shares * average_cost 100.0 * fallback FX 1.0 = 300.0
    assert net_worth == 300.0
