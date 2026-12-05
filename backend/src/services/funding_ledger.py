"""Shared funding-source deduction helper for asset and transaction writes."""

from datetime import datetime

from fastapi import HTTPException
from sqlalchemy.orm import Session

from src import models


def apply_funding_deduction(
    db: Session,
    *,
    source_asset_id: int,
    target_name: str,
    current_user: str,
    deduct_amount: float,
    tx_date: datetime,
    note: str | None = None,
) -> int | None:
    """Deduct funds from a user-owned source asset and return the TRANSFER_OUT tx ID."""
    source_asset = (
        db.query(models.Asset)
        .filter(
            models.Asset.id == source_asset_id,
            models.Asset.user_id == current_user,
        )
        .first()
    )
    if not source_asset:
        raise HTTPException(status_code=404, detail="Source asset not found")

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
    if source_asset.asset_type == models.AssetType.CASH:
        source_asset.quantity -= deduct_amount

    # Flush immediately so callers can link related_transaction_id within the same tx.
    db.flush()
    return source_tx.id
