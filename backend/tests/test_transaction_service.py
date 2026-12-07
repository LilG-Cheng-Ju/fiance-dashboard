"""Offline characterization tests locking TransactionService accounting rules."""

from datetime import UTC, datetime
from decimal import Decimal

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.orm import Session

from src import models, schemas
from src.services.asset_service import AssetService
from src.services.transaction_service import TransactionService


def _create_asset(
    db: Session,
    *,
    user_id: str = "user-1",
    name: str = "Test Asset",
    asset_type: models.AssetType = models.AssetType.STOCK,
    currency: str = "USD",
    symbol: str | None = "AAPL",
    initial_quantity: float = 10.0,
    initial_total_cost: float = 1000.0,
    source_asset_id: int | None = None,
    source_amount: float | None = None,
) -> models.Asset:
    """Seed an asset with a genesis INITIAL transaction via AssetService."""
    payload = schemas.AssetCreate(
        name=name,
        asset_type=asset_type,
        currency=currency,
        symbol=symbol,
        initial_quantity=initial_quantity,
        initial_total_cost=initial_total_cost,
        source_asset_id=source_asset_id,
        source_amount=source_amount,
    )
    return AssetService.create_asset(db, payload, user_id)


def test_market_buy_updates_moving_average_and_reactivates_archived_asset(
    db_session: Session,
) -> None:
    asset = _create_asset(
        db_session,
        asset_type=models.AssetType.STOCK,
        symbol="AAPL",
        initial_quantity=10.0,
        initial_total_cost=1000.0,
    )
    asset.status = models.AssetStatus.ARCHIVED
    db_session.commit()

    tx = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=asset.id,
            transaction_type=models.TransactionType.BUY,
            amount=-600.0,
            quantity_change=10.0,
            price_at_transaction=60.0,
        ),
        "user-1",
    )

    db_session.refresh(asset)
    assert asset.quantity == 20.0
    assert asset.book_value == 1600.0
    assert asset.average_cost == 80.0
    assert asset.status == models.AssetStatus.ACTIVE
    assert tx.balance_after == 1600.0
    assert tx.realized_pnl is None


def test_market_partial_and_full_sell_realizes_pnl_and_archives_at_zero(
    db_session: Session,
) -> None:
    asset = _create_asset(
        db_session,
        asset_type=models.AssetType.CRYPTO,
        symbol="BTC-USD",
        initial_quantity=10.0,
        initial_total_cost=1000.0,
    )

    partial_sell = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=asset.id,
            transaction_type=models.TransactionType.SELL,
            amount=600.0,
            quantity_change=-4.0,
            price_at_transaction=150.0,
        ),
        "user-1",
    )

    db_session.refresh(asset)
    assert partial_sell.realized_pnl == 200.0
    assert asset.quantity == 6.0
    assert asset.book_value == 600.0
    assert asset.average_cost == 100.0
    assert asset.status == models.AssetStatus.ACTIVE

    full_sell = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=asset.id,
            transaction_type=models.TransactionType.SELL,
            amount=900.0,
            quantity_change=-6.0,
            price_at_transaction=150.0,
        ),
        "user-1",
    )

    db_session.refresh(asset)
    assert full_sell.realized_pnl == 300.0
    assert asset.quantity == 0.0
    assert asset.book_value == 0.0
    assert asset.average_cost == 100.0
    assert asset.status == models.AssetStatus.ARCHIVED


def test_foreign_cash_inflow_and_outflow_tracks_weighted_average_fx_rate(
    db_session: Session,
) -> None:
    usd_cash = _create_asset(
        db_session,
        name="USD Savings",
        asset_type=models.AssetType.CASH,
        currency="USD",
        symbol=None,
        initial_quantity=100.0,
        initial_total_cost=3000.0,
    )
    assert usd_cash.average_cost == 30.0

    TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=usd_cash.id,
            transaction_type=models.TransactionType.DEPOSIT,
            amount=100.0,
            quantity_change=100.0,
            exchange_rate=32.0,
            source_amount=3200.0,
            source_currency="TWD",
        ),
        "user-1",
    )

    db_session.refresh(usd_cash)
    assert usd_cash.book_value == 200.0
    assert usd_cash.quantity == 200.0
    assert usd_cash.average_cost == 31.0

    TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=usd_cash.id,
            transaction_type=models.TransactionType.WITHDRAW,
            amount=-50.0,
            quantity_change=-50.0,
        ),
        "user-1",
    )

    db_session.refresh(usd_cash)
    assert usd_cash.book_value == 150.0
    assert usd_cash.quantity == 150.0
    assert usd_cash.average_cost == 31.0


def test_liability_and_credit_card_transactions_accumulate_and_repay(
    db_session: Session,
) -> None:
    card = _create_asset(
        db_session,
        name="Travel Card",
        asset_type=models.AssetType.CREDIT_CARD,
        currency="TWD",
        symbol=None,
        initial_quantity=-1000.0,
        initial_total_cost=-1000.0,
    )

    TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=card.id,
            transaction_type=models.TransactionType.WITHDRAW,
            amount=-500.0,
            quantity_change=-500.0,
        ),
        "user-1",
    )
    db_session.refresh(card)
    assert card.book_value == -1500.0
    assert card.quantity == -1500.0

    TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=card.id,
            transaction_type=models.TransactionType.DEPOSIT,
            amount=1200.0,
            quantity_change=1200.0,
        ),
        "user-1",
    )
    db_session.refresh(card)
    assert card.book_value == -300.0
    assert card.quantity == -300.0


def test_transaction_with_funding_source_deducts_cash_and_deletes_recursively(
    db_session: Session,
) -> None:
    twd_bank = _create_asset(
        db_session,
        name="TWD Bank",
        asset_type=models.AssetType.CASH,
        currency="TWD",
        symbol=None,
        initial_quantity=50000.0,
        initial_total_cost=50000.0,
    )
    stock = _create_asset(
        db_session,
        name="Gold ETF",
        asset_type=models.AssetType.GOLD,
        currency="USD",
        symbol="GLD",
        initial_quantity=1.0,
        initial_total_cost=200.0,
    )

    buy_tx = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=stock.id,
            transaction_type=models.TransactionType.BUY,
            amount=-300.0,
            quantity_change=1.0,
            exchange_rate=31.0,
            source_asset_id=twd_bank.id,
            source_amount=9300.0,
            source_currency="TWD",
        ),
        "user-1",
    )

    db_session.refresh(twd_bank)
    db_session.refresh(stock)
    assert buy_tx.related_transaction_id is not None
    assert twd_bank.book_value == 40700.0
    assert twd_bank.quantity == 40700.0
    assert stock.quantity == 2.0
    assert stock.book_value == 500.0
    assert stock.average_cost == 250.0

    TransactionService.delete(db_session, buy_tx.id, "user-1")

    db_session.refresh(twd_bank)
    db_session.refresh(stock)
    assert twd_bank.book_value == 50000.0
    assert twd_bank.quantity == 50000.0
    assert stock.quantity == 1.0
    assert stock.book_value == 200.0
    assert stock.average_cost == 200.0
    assert (
        db_session.query(models.Transaction)
        .filter(models.Transaction.id == buy_tx.related_transaction_id)
        .first()
        is None
    )


def test_delete_sell_and_cash_inflow_rolls_back_cost_and_resets_zero_rate(
    db_session: Session,
) -> None:
    stock = _create_asset(
        db_session,
        asset_type=models.AssetType.STOCK,
        symbol="MSFT",
        initial_quantity=10.0,
        initial_total_cost=1000.0,
    )
    full_sell = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=stock.id,
            transaction_type=models.TransactionType.SELL,
            amount=1300.0,
            quantity_change=-10.0,
        ),
        "user-1",
    )

    db_session.refresh(stock)
    assert stock.status == models.AssetStatus.ARCHIVED

    TransactionService.delete(db_session, full_sell.id, "user-1")
    db_session.refresh(stock)
    assert stock.quantity == 10.0
    assert stock.book_value == 1000.0
    assert stock.average_cost == 100.0
    assert stock.status == models.AssetStatus.ACTIVE

    usd_cash = _create_asset(
        db_session,
        name="USD Wallet",
        asset_type=models.AssetType.CASH,
        currency="USD",
        symbol=None,
        initial_quantity=100.0,
        initial_total_cost=3000.0,
    )
    inflow = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=usd_cash.id,
            transaction_type=models.TransactionType.DEPOSIT,
            amount=100.0,
            quantity_change=100.0,
            source_amount=3200.0,
        ),
        "user-1",
    )
    TransactionService.delete(db_session, inflow.id, "user-1")
    db_session.refresh(usd_cash)
    assert usd_cash.book_value == 100.0
    assert usd_cash.average_cost == 30.0

    initial_tx = (
        db_session.query(models.Transaction)
        .filter(models.Transaction.asset_id == usd_cash.id)
        .first()
    )
    assert initial_tx is not None
    TransactionService.delete(db_session, initial_tx.id, "user-1")
    db_session.refresh(usd_cash)
    assert usd_cash.book_value == 0.0
    assert usd_cash.average_cost == 0.0


def test_sell_and_withdraw_with_destination_account_credits_and_rolls_back(
    db_session: Session,
) -> None:
    twd_cash = _create_asset(
        db_session,
        name="Settlement Cash",
        asset_type=models.AssetType.CASH,
        currency="TWD",
        symbol=None,
        initial_quantity=10000.0,
        initial_total_cost=10000.0,
    )
    usd_cash = _create_asset(
        db_session,
        name="USD Account",
        asset_type=models.AssetType.CASH,
        currency="USD",
        symbol=None,
        initial_quantity=100.0,
        initial_total_cost=3000.0,
    )
    twd_stock = _create_asset(
        db_session,
        name="TSMC",
        asset_type=models.AssetType.STOCK,
        currency="TWD",
        symbol="2330",
        initial_quantity=10.0,
        initial_total_cost=1000.0,
    )
    usd_stock = _create_asset(
        db_session,
        name="Nvidia",
        asset_type=models.AssetType.STOCK,
        currency="USD",
        symbol="NVDA",
        initial_quantity=10.0,
        initial_total_cost=1000.0,
    )

    sell_twd = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=twd_stock.id,
            transaction_type=models.TransactionType.SELL,
            amount=600.0,
            quantity_change=-5.0,
            source_asset_id=twd_cash.id,
            source_amount=600.0,
        ),
        "user-1",
    )
    db_session.refresh(twd_cash)
    assert twd_cash.book_value == 10600.0
    assert twd_cash.quantity == 10600.0
    assert sell_twd.related_transaction_id is not None
    linked_twd = (
        db_session.query(models.Transaction)
        .filter(models.Transaction.id == sell_twd.related_transaction_id)
        .one()
    )
    assert linked_twd.transaction_type == models.TransactionType.TRANSFER_IN
    assert linked_twd.amount == 600.0

    TransactionService.delete(db_session, sell_twd.id, "user-1")
    db_session.refresh(twd_cash)
    db_session.refresh(twd_stock)
    assert twd_cash.book_value == 10000.0
    assert twd_cash.quantity == 10000.0
    assert twd_stock.quantity == 10.0
    assert twd_stock.book_value == 1000.0

    sell_usd = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=usd_stock.id,
            transaction_type=models.TransactionType.SELL,
            amount=600.0,
            quantity_change=-5.0,
            source_asset_id=usd_cash.id,
            source_amount=600.0,
        ),
        "user-1",
    )
    db_session.refresh(usd_cash)
    assert usd_cash.book_value == 700.0
    assert usd_cash.quantity == 700.0
    assert usd_cash.average_cost == 30.0

    TransactionService.delete(db_session, sell_usd.id, "user-1")
    db_session.refresh(usd_cash)
    assert usd_cash.book_value == 100.0
    assert usd_cash.average_cost == 30.0

    withdraw_twd = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=twd_cash.id,
            transaction_type=models.TransactionType.WITHDRAW,
            amount=-32000.0,
            quantity_change=-32000.0,
            source_asset_id=usd_cash.id,
            source_amount=1000.0,
            source_currency="USD",
        ),
        "user-1",
    )
    db_session.refresh(twd_cash)
    db_session.refresh(usd_cash)
    assert twd_cash.book_value == -22000.0
    assert usd_cash.book_value == 1100.0
    assert usd_cash.average_cost == Decimal("31.81818182")

    TransactionService.delete(db_session, withdraw_twd.id, "user-1")
    db_session.refresh(twd_cash)
    db_session.refresh(usd_cash)
    assert twd_cash.book_value == 10000.0
    assert usd_cash.book_value == 100.0
    assert usd_cash.average_cost == Decimal("30.00000002")

    with pytest.raises(HTTPException) as exc_info:
        TransactionService.create(
            db_session,
            schemas.TransactionCreate(
                asset_id=twd_cash.id,
                transaction_type=models.TransactionType.WITHDRAW,
                amount=-100.0,
                quantity_change=-100.0,
                source_asset_id=twd_cash.id,
                source_amount=100.0,
            ),
            "user-1",
        )
    assert exc_info.value.status_code == 400


def test_delete_zero_quantity_dividend_preserves_market_cost_basis(
    db_session: Session,
) -> None:
    stock = _create_asset(
        db_session,
        name="Dividend Stock",
        asset_type=models.AssetType.STOCK,
        currency="TWD",
        symbol="2330",
        initial_quantity=10.0,
        initial_total_cost=1000.0,
    )

    dividend_tx = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=stock.id,
            transaction_type=models.TransactionType.DIVIDEND,
            amount=50.0,
            quantity_change=0.0,
        ),
        "user-1",
    )
    db_session.refresh(stock)
    assert stock.book_value == 1000.0

    TransactionService.delete(db_session, dividend_tx.id, "user-1")
    db_session.refresh(stock)
    assert stock.book_value == 1000.0
    assert stock.average_cost == 100.0


def test_explicit_transaction_date_persists_on_tx_and_linked_transfer(
    db_session: Session,
) -> None:
    cash = _create_asset(
        db_session,
        name="Settlement Cash",
        asset_type=models.AssetType.CASH,
        currency="TWD",
        symbol=None,
        initial_quantity=10000.0,
        initial_total_cost=10000.0,
    )
    stock = _create_asset(
        db_session,
        name="TSMC",
        asset_type=models.AssetType.STOCK,
        currency="TWD",
        symbol="2330",
        initial_quantity=10.0,
        initial_total_cost=1000.0,
    )

    custom_date = datetime(2026, 2, 14, 0, 0, 0)
    buy_tx = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=stock.id,
            transaction_type=models.TransactionType.BUY,
            amount=-500.0,
            quantity_change=5.0,
            transaction_date=custom_date,
            source_asset_id=cash.id,
            source_amount=500.0,
        ),
        "user-1",
    )
    assert buy_tx.transaction_date == datetime(2026, 2, 14, 0, 0, 0, tzinfo=UTC)
    assert buy_tx.related_transaction_id is not None
    linked_tx = (
        db_session.query(models.Transaction)
        .filter(models.Transaction.id == buy_tx.related_transaction_id)
        .one()
    )
    assert linked_tx.transaction_date == datetime(2026, 2, 14, 0, 0, 0, tzinfo=UTC)

    tz_aware_sell = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=stock.id,
            transaction_type=models.TransactionType.SELL,
            amount=300.0,
            quantity_change=-2.0,
            transaction_date=datetime(2026, 2, 15, 1, 30, tzinfo=UTC),
        ),
        "user-1",
    )
    assert tz_aware_sell.transaction_date == datetime(2026, 2, 15, 1, 30, 0, tzinfo=UTC)


def test_market_oversell_rejected_and_invalid_buy_rollback_blocked(
    db_session: Session,
) -> None:
    stock = _create_asset(
        db_session,
        name="TSMC",
        asset_type=models.AssetType.STOCK,
        currency="TWD",
        symbol="2330",
        initial_quantity=10.0,
        initial_total_cost=1000.0,
    )

    with pytest.raises(HTTPException) as oversell_exc:
        TransactionService.create(
            db_session,
            schemas.TransactionCreate(
                asset_id=stock.id,
                transaction_type=models.TransactionType.SELL,
                amount=1500.0,
                quantity_change=-15.0,
            ),
            "user-1",
        )
    assert oversell_exc.value.status_code == 400

    db_session.refresh(stock)
    assert stock.quantity == 10.0
    assert stock.book_value == 1000.0
    assert stock.status == models.AssetStatus.ACTIVE

    buy_tx = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=stock.id,
            transaction_type=models.TransactionType.BUY,
            amount=-1000.0,
            quantity_change=10.0,
        ),
        "user-1",
    )
    TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=stock.id,
            transaction_type=models.TransactionType.SELL,
            amount=1800.0,
            quantity_change=-15.0,
        ),
        "user-1",
    )
    db_session.refresh(stock)
    assert stock.quantity == 5.0

    # Deleting the 10-share BUY while only 5 shares remain must fail closed.
    with pytest.raises(HTTPException) as rollback_exc:
        TransactionService.delete(db_session, buy_tx.id, "user-1")
    assert rollback_exc.value.status_code == 400
    db_session.refresh(stock)
    assert stock.quantity == 5.0
    assert stock.book_value == 500.0


def test_credit_empty_foreign_cash_requires_fx_and_updates_weighted_avg(
    db_session: Session,
) -> None:
    empty_usd = _create_asset(
        db_session,
        name="Empty USD",
        asset_type=models.AssetType.CASH,
        currency="USD",
        symbol=None,
        initial_quantity=0.0,
        initial_total_cost=0.0,
    )
    assert empty_usd.average_cost == Decimal("0")

    usd_stock = _create_asset(
        db_session,
        name="AAPL",
        asset_type=models.AssetType.STOCK,
        currency="USD",
        symbol="AAPL",
        initial_quantity=10.0,
        initial_total_cost=1000.0,
    )

    with pytest.raises(HTTPException) as exc_info:
        TransactionService.create(
            db_session,
            schemas.TransactionCreate(
                asset_id=usd_stock.id,
                transaction_type=models.TransactionType.SELL,
                amount=500.0,
                quantity_change=-5.0,
                source_asset_id=empty_usd.id,
                source_amount=500.0,
            ),
            "user-1",
        )
    assert exc_info.value.status_code == 400

    TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=usd_stock.id,
            transaction_type=models.TransactionType.SELL,
            amount=500.0,
            quantity_change=-5.0,
            source_asset_id=empty_usd.id,
            source_amount=500.0,
            exchange_rate=32.0,
        ),
        "user-1",
    )
    db_session.refresh(empty_usd)
    assert empty_usd.book_value == Decimal("500")
    assert empty_usd.average_cost == Decimal("32")

    TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=usd_stock.id,
            transaction_type=models.TransactionType.SELL,
            amount=500.0,
            quantity_change=-5.0,
            source_asset_id=empty_usd.id,
            source_amount=500.0,
            exchange_rate=30.0,
        ),
        "user-1",
    )
    db_session.refresh(empty_usd)
    assert empty_usd.book_value == Decimal("1000")
    assert empty_usd.average_cost == Decimal("31")


def test_source_amount_zero_is_preserved(db_session: Session) -> None:
    twd_bank = _create_asset(
        db_session,
        name="TWD Bank",
        asset_type=models.AssetType.CASH,
        currency="TWD",
        symbol=None,
        initial_quantity=1000.0,
        initial_total_cost=1000.0,
    )
    stock = _create_asset(
        db_session,
        name="TSMC",
        asset_type=models.AssetType.STOCK,
        currency="TWD",
        symbol="2330",
        initial_quantity=10.0,
        initial_total_cost=1000.0,
    )

    buy_tx = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=stock.id,
            transaction_type=models.TransactionType.BUY,
            amount=-100.0,
            quantity_change=1.0,
            source_asset_id=twd_bank.id,
            source_amount=0.0,
        ),
        "user-1",
    )
    db_session.refresh(twd_bank)
    assert twd_bank.book_value == Decimal("1000")
    assert buy_tx.source_amount == Decimal("0")
    assert buy_tx.related_transaction_id is None

    usd_cash = _create_asset(
        db_session,
        name="USD Cash",
        asset_type=models.AssetType.CASH,
        currency="USD",
        symbol=None,
        initial_quantity=100.0,
        initial_total_cost=3000.0,
    )
    TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=usd_cash.id,
            transaction_type=models.TransactionType.DEPOSIT,
            amount=100.0,
            quantity_change=100.0,
            source_amount=0.0,
        ),
        "user-1",
    )
    db_session.refresh(usd_cash)
    assert usd_cash.book_value == Decimal("200")
    assert usd_cash.average_cost == Decimal("15")


def test_transaction_sign_and_non_negative_validation_and_decimal_precision(
    db_session: Session,
) -> None:
    stock = _create_asset(
        db_session,
        name="TSMC",
        asset_type=models.AssetType.STOCK,
        currency="TWD",
        symbol="2330",
        initial_quantity=1.0,
        initial_total_cost=100.0,
    )

    invalid_payloads: list[dict[str, object]] = [
        {
            "asset_id": stock.id,
            "transaction_type": models.TransactionType.BUY,
            "amount": -100.0,
            "quantity_change": 0.0,
        },
        {
            "asset_id": stock.id,
            "transaction_type": models.TransactionType.BUY,
            "amount": 100.0,
            "quantity_change": 1.0,
        },
        {
            "asset_id": stock.id,
            "transaction_type": models.TransactionType.SELL,
            "amount": 100.0,
            "quantity_change": 0.0,
        },
        {
            "asset_id": stock.id,
            "transaction_type": models.TransactionType.SELL,
            "amount": -100.0,
            "quantity_change": -1.0,
        },
        {
            "asset_id": stock.id,
            "transaction_type": models.TransactionType.BUY,
            "amount": -100.0,
            "quantity_change": 1.0,
            "price_at_transaction": -5.0,
        },
        {
            "asset_id": stock.id,
            "transaction_type": models.TransactionType.BUY,
            "amount": -100.0,
            "quantity_change": 1.0,
            "source_amount": -1.0,
        },
        {
            "asset_id": stock.id,
            "transaction_type": models.TransactionType.BUY,
            "amount": -100.0,
            "quantity_change": 1.0,
            "exchange_rate": 0.0,
        },
    ]
    for payload in invalid_payloads:
        with pytest.raises(ValidationError):
            schemas.TransactionCreate(**payload)

    # Service-level defense-in-depth when Pydantic validation is bypassed.
    for bypassed in (
        schemas.TransactionCreate.model_construct(
            asset_id=stock.id,
            transaction_type=models.TransactionType.BUY,
            amount=50.0,
            quantity_change=1.0,
        ),
        schemas.TransactionCreate.model_construct(
            asset_id=stock.id,
            transaction_type=models.TransactionType.SELL,
            amount=50.0,
            quantity_change=1.0,
        ),
        schemas.TransactionCreate.model_construct(
            asset_id=stock.id,
            transaction_type=models.TransactionType.DEPOSIT,
            amount=50.0,
            quantity_change=50.0,
            price_at_transaction=-1.0,
        ),
        schemas.TransactionCreate.model_construct(
            asset_id=stock.id,
            transaction_type=models.TransactionType.DEPOSIT,
            amount=50.0,
            quantity_change=50.0,
            source_amount=-1.0,
        ),
    ):
        with pytest.raises(HTTPException) as exc_info:
            TransactionService.create(db_session, bypassed, "user-1")
        assert exc_info.value.status_code == 400

    # Decimal precision without 0.1 + 0.2 float drift & JSON numeric output.
    cash = _create_asset(
        db_session,
        name="Decimal Cash",
        asset_type=models.AssetType.CASH,
        currency="TWD",
        symbol=None,
        initial_quantity=0.1,
        initial_total_cost=0.1,
    )
    dep_tx = TransactionService.create(
        db_session,
        schemas.TransactionCreate(
            asset_id=cash.id,
            transaction_type=models.TransactionType.DEPOSIT,
            amount=0.2,
            quantity_change=0.2,
        ),
        "user-1",
    )
    db_session.refresh(cash)
    assert cash.book_value == Decimal("0.3")
    assert cash.quantity == Decimal("0.3")

    dumped = schemas.TransactionResponse.model_validate(dep_tx).model_dump(mode="json")
    assert type(dumped["amount"]) is float
    assert type(dumped["balance_after"]) is float
    assert dumped["balance_after"] == 0.3
