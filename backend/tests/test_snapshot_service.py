"""Offline characterization tests for SnapshotService daily net-worth rollup."""

from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from src import models, schemas
from src.core import time as core_time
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


def test_snapshot_falls_back_to_average_cost_when_stock_quote_fails(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _seed_user(db_session, "quote-fallback-user")
    db_session.add(
        models.Asset(
            name="Fallback Stock",
            user_id="quote-fallback-user",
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

    def _raise_market_error(*_args: object, **_kwargs: object) -> dict[str, object]:
        raise ValueError("market offline")

    monkeypatch.setattr(market, "get_stock_data", _raise_market_error)
    monkeypatch.setattr(
        market,
        "get_exchange_rate",
        lambda from_curr, to_curr: (
            31.0 if (from_curr, to_curr) == ("USD", "TWD") else 1.0
        ),
    )

    net_worth = SnapshotService.create_daily_snapshot(
        db_session, "quote-fallback-user", date(2026, 3, 16)
    )
    # 3 shares * average_cost 100.0 * USD/TWD 31.0 = 9300.0
    assert net_worth == 9300.0


def test_snapshot_aborts_instead_of_writing_unit_fx_when_exchange_rate_fails(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _seed_user(db_session, "fx-abort-user")
    db_session.add(
        models.Asset(
            name="USD Cash",
            user_id="fx-abort-user",
            asset_type=models.AssetType.CASH,
            status=models.AssetStatus.ACTIVE,
            include_in_net_worth=True,
            quantity=100.0,
            book_value=100.0,
            average_cost=30.0,
            currency="USD",
        )
    )
    db_session.commit()

    def _raise_fx_error(*_args: object, **_kwargs: object) -> float:
        raise ValueError("fx offline")

    monkeypatch.setattr(market, "get_exchange_rate", _raise_fx_error)

    with pytest.raises(ValueError, match="fx offline"):
        SnapshotService.create_daily_snapshot(
            db_session, "fx-abort-user", date(2026, 3, 16)
        )

    assert db_session.query(models.AssetSnapshot).count() == 0


def test_exchange_rate_retries_with_capped_exponential_backoff(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    market.rate_cache._cache.clear()
    recorded_delays: list[float] = []
    monkeypatch.setattr(market, "_sleep", recorded_delays.append)

    class _FastInfo:
        def __init__(self, last_price: float) -> None:
            self.last_price = last_price

    class _TickerStub:
        def __init__(self, last_price: float) -> None:
            self.fast_info = _FastInfo(last_price)

    attempts = {"TWD=X": 0}

    def _fake_ticker(symbol: str) -> _TickerStub:
        if symbol != "TWD=X":
            raise AssertionError(f"Unexpected ticker symbol: {symbol}")
        attempts[symbol] += 1
        if attempts[symbol] < 3:
            raise ConnectionError("transient Yahoo rate limit")
        return _TickerStub(32.5)

    monkeypatch.setattr(market.yf, "Ticker", _fake_ticker)

    rate = market.get_exchange_rate("USD", "TWD")
    assert rate == 32.5
    assert attempts["TWD=X"] == 3
    assert recorded_delays == [0.5, 1.0]

    # Direct helper check: delays double exponentially and stop at max_delay=2.0.
    capped_delays: list[float] = []
    call_count = 0

    def _eventual_success() -> str:
        nonlocal call_count
        call_count += 1
        if call_count < 5:
            raise TimeoutError("upstream timeout")
        return "ok"

    result = market._retry_with_backoff(
        _eventual_success,
        max_attempts=5,
        sleep_fn=capped_delays.append,
    )
    assert result == "ok"
    assert capped_delays == [0.5, 1.0, 2.0, 2.0]

    # Validation errors fail immediately without triggering retry delays.
    recorded_delays.clear()
    with pytest.raises(ValueError, match="Unsupported currency"):
        market.get_exchange_rate("INVALID", "TWD")
    assert recorded_delays == []


def test_snapshot_defaults_to_explicit_taipei_utc8_date(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _seed_user(db_session, "tz-user")
    db_session.add(
        models.Asset(
            name="TWD Wallet",
            user_id="tz-user",
            asset_type=models.AssetType.CASH,
            status=models.AssetStatus.ACTIVE,
            include_in_net_worth=True,
            quantity=1200.0,
            book_value=1200.0,
            average_cost=1.0,
            currency="TWD",
        )
    )
    db_session.commit()

    # 2026-04-15 17:00 UTC is 2026-04-16 01:00 Asia/Taipei (UTC+8).
    class _FixedDatetime:
        @classmethod
        def now(cls, tz: object = None) -> datetime:
            base = datetime(2026, 4, 15, 17, 0, tzinfo=UTC)
            return base.astimezone(tz) if tz is not None else base  # type: ignore[arg-type]

    monkeypatch.setattr(core_time, "datetime", _FixedDatetime)

    assert core_time.app_today() == date(2026, 4, 16)
    SnapshotService.create_daily_snapshot(db_session, "tz-user")
    snap = SnapshotService.get_snapshot_for_date(
        db_session, "tz-user", date(2026, 4, 16)
    )
    assert snap is not None
    assert snap.total_net_worth == 1200.0


def test_snapshot_decimal_aggregation_avoids_float_drift_and_outputs_numeric_json(
    db_session: Session,
) -> None:
    _seed_user(db_session, "decimal-snap-user")
    db_session.add_all(
        [
            models.Asset(
                name="Cash A",
                user_id="decimal-snap-user",
                asset_type=models.AssetType.CASH,
                status=models.AssetStatus.ACTIVE,
                include_in_net_worth=True,
                quantity=Decimal("0.1"),
                book_value=Decimal("0.1"),
                average_cost=Decimal("1"),
                currency="TWD",
            ),
            models.Asset(
                name="Cash B",
                user_id="decimal-snap-user",
                asset_type=models.AssetType.CASH,
                status=models.AssetStatus.ACTIVE,
                include_in_net_worth=True,
                quantity=Decimal("0.2"),
                book_value=Decimal("0.2"),
                average_cost=Decimal("1"),
                currency="TWD",
            ),
        ]
    )
    db_session.commit()

    target = date(2026, 5, 1)
    net_worth = SnapshotService.create_daily_snapshot(
        db_session, "decimal-snap-user", target
    )
    assert type(net_worth) is float
    assert net_worth == 0.3

    row = SnapshotService.get_snapshot_for_date(
        db_session, "decimal-snap-user", target
    )
    assert row is not None
    assert row.total_net_worth == Decimal("0.3000")
    assert row.breakdown == {"CASH": 0.3}

    dumped = schemas.AssetSnapshotResponse.model_validate(row).model_dump(mode="json")
    assert type(dumped["total_net_worth"]) is float
    assert type(dumped["breakdown"]["CASH"]) is float
    assert dumped["total_net_worth"] == 0.3
