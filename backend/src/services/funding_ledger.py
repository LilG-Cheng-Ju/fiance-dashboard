"""Shared funding-source deduction helper for asset and transaction writes."""

from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from src import models
from src.services.inventory_accounting import (
    SIMPLE_ASSET_TYPES,
    apply_simple_transaction,
)


def _resolve_linked_asset(
    db: Session,
    *,
    source_asset_id: int,
    target_asset_id: int | None,
    current_user: str,
) -> models.Asset:
    """Fetch a user-owned linked asset and reject self-referential transfers."""
    linked_asset = db.scalar(
        select(models.Asset).where(
            models.Asset.id == source_asset_id,
            models.Asset.user_id == current_user,
        )
    )
    if not linked_asset:
        raise HTTPException(status_code=404, detail="Source asset not found")
    if target_asset_id is not None and linked_asset.id == target_asset_id:
        raise HTTPException(
            status_code=400, detail="Linked account cannot be the same asset"
        )
    return linked_asset


def apply_funding_deduction(
    db: Session,
    *,
    source_asset_id: int,
    target_asset_id: int | None = None,
    target_name: str,
    current_user: str,
    deduct_amount: float,
    tx_date: datetime,
    note: str | None = None,
) -> int | None:
    """Deduct funds from a user-owned source asset and return the TRANSFER_OUT tx ID."""
    source_asset = _resolve_linked_asset(
        db,
        source_asset_id=source_asset_id,
        target_asset_id=target_asset_id,
        current_user=current_user,
    )

    if deduct_amount <= 0:
        return None

    tx_note = note if note is not None else f"交易扣款: {target_name}"
    source_tx = models.Transaction(
        asset_id=source_asset.id,
        user_id=current_user,
        transaction_type=models.TransactionType.TRANSFER_OUT,
        amount=-deduct_amount,
        balance_after=source_asset.book_value - deduct_amount,
        note=tx_note,
        transaction_date=tx_date,
    )
    db.add(source_tx)

    source_asset.book_value -= deduct_amount
    if source_asset.asset_type in SIMPLE_ASSET_TYPES:
        source_asset.quantity -= deduct_amount

    # Flush immediately so callers can link related_transaction_id within the same tx.
    db.flush()
    return source_tx.id


def apply_funding_credit(
    db: Session,
    *,
    source_asset_id: int,
    target_asset_id: int | None = None,
    target_name: str,
    current_user: str,
    credit_amount: float,
    tx_date: datetime,
    origin_currency: str | None = None,
    origin_amount: float | None = None,
    note: str | None = None,
) -> int | None:
    """Credit proceeds into a destination asset and return the TRANSFER_IN tx ID."""
    destination_asset = _resolve_linked_asset(
        db,
        source_asset_id=source_asset_id,
        target_asset_id=target_asset_id,
        current_user=current_user,
    )

    if credit_amount <= 0:
        return None

    # Record base-currency cost so deleting TRANSFER_IN restores FX average_cost.
    if destination_asset.currency == "TWD":
        added_base_cost = credit_amount
    elif (
        origin_currency == "TWD"
        and origin_amount is not None
        and abs(origin_amount) > 0
    ):
        added_base_cost = abs(origin_amount)
    else:
        existing_rate = (
            destination_asset.average_cost
            if destination_asset.average_cost > 0
            else 1.0
        )
        added_base_cost = credit_amount * existing_rate

    apply_simple_transaction(
        destination_asset, credit_amount, credit_amount, added_base_cost
    )

    tx_note = note if note is not None else f"交易入帳: {target_name}"
    dest_tx = models.Transaction(
        asset_id=destination_asset.id,
        user_id=current_user,
        transaction_type=models.TransactionType.TRANSFER_IN,
        amount=credit_amount,
        quantity_change=credit_amount,
        source_amount=added_base_cost,
        balance_after=destination_asset.book_value,
        note=tx_note,
        transaction_date=tx_date,
    )
    db.add(dest_tx)

    # Flush immediately so callers can link related_transaction_id within the same tx.
    db.flush()
    return dest_tx.id
