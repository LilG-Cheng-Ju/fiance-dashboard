"""Offline characterization tests for AssetService and cross-user isolation."""

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src import models, schemas
from src.services.asset_service import AssetService
from src.services.transaction_service import TransactionService


def test_create_simple_and_market_assets_sets_expected_valuation_fields(
    db_session: Session,
) -> None:
    usd_cash = AssetService.create_asset(
        db_session,
        schemas.AssetCreate(
            name="USD Account",
            asset_type=models.AssetType.CASH,
            currency="USD",
            initial_quantity=100.0,
            initial_total_cost=3100.0,
        ),
        "user-a",
    )
    assert usd_cash.book_value == 100.0
    assert usd_cash.quantity == 100.0
    assert usd_cash.average_cost == 31.0

    etf = AssetService.create_asset(
        db_session,
        schemas.AssetCreate(
            name="VT",
            asset_type=models.AssetType.STOCK,
            currency="USD",
            symbol="VT",
            initial_quantity=5.0,
            initial_total_cost=550.0,
            meta_data={"region": "US"},
        ),
        "user-a",
    )
    assert etf.book_value == 550.0
    assert etf.quantity == 5.0
    assert etf.average_cost == 110.0
    assert etf.meta_data == {"region": "US", "website": None, "logo_url": None}


def test_create_asset_with_source_deducts_cash_and_links_genesis_transaction(
    db_session: Session,
) -> None:
    twd_cash = AssetService.create_asset(
        db_session,
        schemas.AssetCreate(
            name="Main Bank",
            asset_type=models.AssetType.CASH,
            currency="TWD",
            initial_quantity=10000.0,
            initial_total_cost=10000.0,
        ),
        "user-a",
    )

    nvda = AssetService.create_asset(
        db_session,
        schemas.AssetCreate(
            name="NVDA",
            asset_type=models.AssetType.STOCK,
            currency="USD",
            symbol="NVDA",
            initial_quantity=2.0,
            initial_total_cost=200.0,
            source_asset_id=twd_cash.id,
            source_amount=6400.0,
            source_currency="TWD",
            exchange_rate=32.0,
        ),
        "user-a",
    )

    db_session.refresh(twd_cash)
    assert twd_cash.book_value == 3600.0
    assert twd_cash.quantity == 3600.0

    nvda_txs = TransactionService.get_by_asset_id(db_session, nvda.id, "user-a")
    assert len(nvda_txs) == 1
    assert nvda_txs[0].transaction_type == models.TransactionType.INITIAL
    assert nvda_txs[0].related_transaction_id is not None

    bank_txs = TransactionService.get_by_asset_id(db_session, twd_cash.id, "user-a")
    assert bank_txs[0].transaction_type == models.TransactionType.TRANSFER_OUT
    assert bank_txs[0].amount == -6400.0


def test_create_zero_balance_asset_skips_genesis_transaction(
    db_session: Session,
) -> None:
    empty_wallet = AssetService.create_asset(
        db_session,
        schemas.AssetCreate(
            name="Empty Wallet",
            asset_type=models.AssetType.CASH,
            currency="TWD",
            initial_quantity=0.0,
            initial_total_cost=0.0,
        ),
        "user-a",
    )
    assert empty_wallet.status == models.AssetStatus.ACTIVE
    assert empty_wallet.average_cost == 1.0
    assert (
        TransactionService.get_by_asset_id(db_session, empty_wallet.id, "user-a") == []
    )


def test_update_delete_and_cross_user_isolation_returns_404(
    db_session: Session,
) -> None:
    asset = AssetService.create_asset(
        db_session,
        schemas.AssetCreate(
            name="User A Cash",
            asset_type=models.AssetType.CASH,
            currency="TWD",
            initial_quantity=500.0,
            initial_total_cost=500.0,
        ),
        "user-a",
    )

    updated = AssetService.update_asset(
        db_session,
        asset.id,
        schemas.AssetUpdate(name="Renamed Cash", include_in_net_worth=False),
        "user-a",
    )
    assert updated.name == "Renamed Cash"
    assert updated.include_in_net_worth is False

    assert AssetService.get_assets(db_session, "user-b") == []

    with pytest.raises(HTTPException) as update_exc:
        AssetService.update_asset(
            db_session,
            asset.id,
            schemas.AssetUpdate(name="Hijacked"),
            "user-b",
        )
    assert update_exc.value.status_code == 404

    with pytest.raises(HTTPException) as delete_exc:
        AssetService.delete_asset(db_session, asset.id, "user-b")
    assert delete_exc.value.status_code == 404

    with pytest.raises(HTTPException) as tx_list_exc:
        TransactionService.get_by_asset_id(db_session, asset.id, "user-b")
    assert tx_list_exc.value.status_code == 404

    tx = TransactionService.get_by_asset_id(db_session, asset.id, "user-a")[0]
    with pytest.raises(HTTPException) as tx_del_exc:
        TransactionService.delete(db_session, tx.id, "user-b")
    assert tx_del_exc.value.status_code == 404

    AssetService.delete_asset(db_session, asset.id, "user-a")
    assert AssetService.get_assets(db_session, "user-a") == []
    assert db_session.query(models.Transaction).count() == 0


def test_delete_funded_asset_rolls_back_source_cash_and_clears_links(
    db_session: Session,
) -> None:
    bank = AssetService.create_asset(
        db_session,
        schemas.AssetCreate(
            name="Main Bank",
            asset_type=models.AssetType.CASH,
            currency="TWD",
            initial_quantity=10000.0,
            initial_total_cost=10000.0,
        ),
        "user-a",
    )

    nvda = AssetService.create_asset(
        db_session,
        schemas.AssetCreate(
            name="NVDA",
            asset_type=models.AssetType.STOCK,
            currency="USD",
            symbol="NVDA",
            initial_quantity=2.0,
            initial_total_cost=200.0,
            source_asset_id=bank.id,
            source_amount=6400.0,
            source_currency="TWD",
            exchange_rate=32.0,
        ),
        "user-a",
    )

    db_session.refresh(bank)
    assert bank.book_value == 3600.0
    assert bank.quantity == 3600.0

    # Deleting the funded asset restores source cash and removes TRANSFER_OUT.
    AssetService.delete_asset(db_session, nvda.id, "user-a")
    db_session.refresh(bank)
    assert bank.book_value == 10000.0
    assert bank.quantity == 10000.0
    bank_txs = TransactionService.get_by_asset_id(db_session, bank.id, "user-a")
    assert len(bank_txs) == 1
    assert bank_txs[0].transaction_type == models.TransactionType.INITIAL

    # Deleting a source asset clears dangling related_transaction_id links.
    tsmc = AssetService.create_asset(
        db_session,
        schemas.AssetCreate(
            name="TSMC",
            asset_type=models.AssetType.STOCK,
            currency="TWD",
            symbol="2330",
            initial_quantity=1.0,
            initial_total_cost=1000.0,
            source_asset_id=bank.id,
            source_amount=1000.0,
        ),
        "user-a",
    )
    AssetService.delete_asset(db_session, bank.id, "user-a")
    tsmc_txs = TransactionService.get_by_asset_id(db_session, tsmc.id, "user-a")
    assert len(tsmc_txs) == 1
    assert tsmc_txs[0].related_transaction_id is None
