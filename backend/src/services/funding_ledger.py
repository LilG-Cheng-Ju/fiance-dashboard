"""Shared funding-source deduction helper for asset and transaction writes."""

from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from src import models
from src.core.decimal_utils import (
    ONE,
    ZERO,
    DecimalInput,
    quantize_amount,
    quantize_rate_qty,
    to_decimal,
    to_optional_decimal,
)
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
    deduct_amount: DecimalInput,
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

    deduct_dec = to_decimal(deduct_amount)
    if deduct_dec <= ZERO:
        return None

    cur_book = to_decimal(source_asset.book_value)
    cur_qty = to_decimal(source_asset.quantity)
    new_book = quantize_amount(cur_book - deduct_dec)

    tx_note = note if note is not None else f"交易扣款: {target_name}"
    source_tx = models.Transaction(
        asset_id=source_asset.id,
        user_id=current_user,
        transaction_type=models.TransactionType.TRANSFER_OUT,
        amount=quantize_amount(-deduct_dec),
        balance_after=new_book,
        note=tx_note,
        transaction_date=tx_date,
    )
    db.add(source_tx)

    source_asset.book_value = new_book
    if source_asset.asset_type in SIMPLE_ASSET_TYPES:
        source_asset.quantity = quantize_rate_qty(cur_qty - deduct_dec)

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
    credit_amount: DecimalInput,
    tx_date: datetime,
    origin_currency: str | None = None,
    origin_amount: DecimalInput | None = None,
    exchange_rate: DecimalInput | None = None,
    note: str | None = None,
) -> int | None:
    """Credit proceeds into a destination asset and return the TRANSFER_IN tx ID."""
    destination_asset = _resolve_linked_asset(
        db,
        source_asset_id=source_asset_id,
        target_asset_id=target_asset_id,
        current_user=current_user,
    )

    credit_dec = to_decimal(credit_amount)
    if credit_dec <= ZERO:
        return None

    origin_amt_dec = to_optional_decimal(origin_amount)
    rate_dec = to_optional_decimal(exchange_rate)
    dest_currency = destination_asset.currency.upper()
    origin_curr = origin_currency.upper() if origin_currency else None
    dest_avg_cost = to_decimal(destination_asset.average_cost)

    # Record base-currency cost so deleting TRANSFER_IN restores FX average_cost.
    if dest_currency == "TWD":
        added_base_cost = quantize_amount(credit_dec)
    elif (
        origin_curr == "TWD"
        and origin_amt_dec is not None
        and abs(origin_amt_dec) > ZERO
    ):
        added_base_cost = quantize_amount(abs(origin_amt_dec))
    elif rate_dec is not None and rate_dec > ZERO:
        added_base_cost = quantize_amount(credit_dec * rate_dec)
    elif dest_avg_cost > ZERO:
        added_base_cost = quantize_amount(credit_dec * dest_avg_cost)
    else:
        raise HTTPException(
            status_code=400,
            detail=(
                "Exchange rate is required when crediting an empty foreign "
                f"currency account ({destination_asset.currency})"
            ),
        )

    apply_simple_transaction(
        destination_asset, credit_dec, credit_dec, added_base_cost
    )

    tx_note = note if note is not None else f"交易入帳: {target_name}"
    tx_rate = (
        quantize_rate_qty(rate_dec)
        if rate_dec is not None and rate_dec > ZERO
        else ONE
    )
    dest_tx = models.Transaction(
        asset_id=destination_asset.id,
        user_id=current_user,
        transaction_type=models.TransactionType.TRANSFER_IN,
        amount=quantize_amount(credit_dec),
        quantity_change=quantize_rate_qty(credit_dec),
        exchange_rate=tx_rate,
        source_amount=added_base_cost,
        balance_after=destination_asset.book_value,
        note=tx_note,
        transaction_date=tx_date,
    )
    db.add(dest_tx)

    # Flush immediately so callers can link related_transaction_id within the same tx.
    db.flush()
    return dest_tx.id
