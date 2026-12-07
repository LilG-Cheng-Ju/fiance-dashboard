"""Inventory and simple-balance accounting helpers for asset valuations."""

from decimal import Decimal

from fastapi import HTTPException

from src import models
from src.core.decimal_utils import (
    ONE,
    QTY_EPSILON,
    ZERO,
    DecimalInput,
    quantize_amount,
    quantize_rate_qty,
    to_decimal,
    to_optional_decimal,
)

MARKET_ASSET_TYPES: frozenset[models.AssetType] = frozenset(
    {
        models.AssetType.STOCK,
        models.AssetType.GOLD,
        models.AssetType.CRYPTO,
    }
)

SIMPLE_ASSET_TYPES: frozenset[models.AssetType] = frozenset(
    {
        models.AssetType.CASH,
        models.AssetType.PENDING,
        models.AssetType.LIABILITY,
        models.AssetType.CREDIT_CARD,
    }
)


def compute_initial_valuation(
    asset_type: models.AssetType,
    initial_quantity: DecimalInput,
    initial_total_cost: DecimalInput,
    *,
    currency: str = "TWD",
    exchange_rate: DecimalInput | None = None,
    source_amount: DecimalInput | None = None,
    source_currency: str | None = None,
) -> tuple[Decimal, Decimal, Decimal]:
    """Compute initial (quantity, book_value, average_cost) for a new asset."""
    qty_dec = to_decimal(initial_quantity)
    cost_dec = to_decimal(initial_total_cost)
    rate_dec = to_optional_decimal(exchange_rate)
    src_amt_dec = to_optional_decimal(source_amount)
    curr_code = currency.strip().upper()
    src_curr_code = source_currency.strip().upper() if source_currency else None

    final_quantity = quantize_rate_qty(qty_dec)

    if asset_type in SIMPLE_ASSET_TYPES:
        final_book_value = quantize_amount(qty_dec)
        if final_quantity == ZERO:
            final_avg_cost = ZERO
        elif asset_type == models.AssetType.CASH:
            if curr_code == "TWD":
                final_avg_cost = ONE
            elif (
                src_amt_dec is not None
                and src_curr_code == "TWD"
                and src_amt_dec > ZERO
            ):
                final_avg_cost = quantize_rate_qty(
                    abs(src_amt_dec) / abs(final_quantity)
                )
            elif cost_dec != ZERO and abs(cost_dec) != abs(final_quantity):
                final_avg_cost = quantize_rate_qty(
                    abs(cost_dec) / abs(final_quantity)
                )
            elif rate_dec is not None and rate_dec > ZERO:
                final_avg_cost = quantize_rate_qty(rate_dec)
            else:
                final_avg_cost = ZERO
        else:
            final_avg_cost = quantize_rate_qty(abs(cost_dec) / abs(final_quantity))
    else:
        final_book_value = quantize_amount(cost_dec)
        final_avg_cost = (
            quantize_rate_qty(cost_dec / final_quantity)
            if final_quantity != ZERO
            else ZERO
        )

    return final_quantity, final_book_value, final_avg_cost


def apply_market_transaction(
    asset: models.Asset,
    amount: DecimalInput,
    quantity_change: DecimalInput,
) -> Decimal | None:
    """Apply a market-asset buy/sell mutation and return realized PnL if sold."""
    amt_dec = to_decimal(amount)
    qty_chg_dec = to_decimal(quantity_change)
    cur_book = to_decimal(asset.book_value)
    cur_qty = to_decimal(asset.quantity)
    cur_avg = to_decimal(asset.average_cost)
    realized_pnl: Decimal | None = None

    if qty_chg_dec > ZERO:
        cost_added = abs(amt_dec)
        new_total_cost = quantize_amount(cur_book + cost_added)
        new_quantity = quantize_rate_qty(cur_qty + qty_chg_dec)

        asset.book_value = new_total_cost
        asset.quantity = new_quantity
        asset.average_cost = (
            quantize_rate_qty(new_total_cost / new_quantity)
            if new_quantity > ZERO
            else ZERO
        )

        if asset.status == models.AssetStatus.ARCHIVED:
            asset.status = models.AssetStatus.ACTIVE
    elif qty_chg_dec < ZERO:
        sell_qty = abs(qty_chg_dec)
        if sell_qty > cur_qty + QTY_EPSILON:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Cannot sell {sell_qty} units; "
                    f"only {cur_qty} available"
                ),
            )

        remaining_qty = cur_qty - sell_qty
        if remaining_qty <= QTY_EPSILON:
            # Treat full-position liquidation within epsilon as exact zero-out
            # so book_value and realized_pnl stay reconcilable on rollback.
            cost_removed = cur_book
            realized_pnl = quantize_amount(amt_dec - cost_removed)
            asset.book_value = ZERO
            asset.quantity = ZERO
            asset.status = models.AssetStatus.ARCHIVED
        else:
            cost_removed = quantize_amount(sell_qty * cur_avg)
            realized_pnl = quantize_amount(amt_dec - cost_removed)
            asset.book_value = quantize_amount(cur_book - cost_removed)
            asset.quantity = quantize_rate_qty(remaining_qty)

    return realized_pnl


def apply_simple_transaction(
    asset: models.Asset,
    amount: DecimalInput,
    quantity_change: DecimalInput,
    source_amount: DecimalInput | None,
) -> None:
    """Apply a cash, pending, credit card, or liability balance mutation."""
    amt_dec = to_decimal(amount)
    qty_chg_dec = to_decimal(quantity_change)
    src_amt_dec = to_optional_decimal(source_amount)
    cur_book = to_decimal(asset.book_value)
    cur_qty = to_decimal(asset.quantity)
    cur_avg = to_decimal(asset.average_cost)

    if asset.asset_type == models.AssetType.CASH and amt_dec > ZERO:
        current_total_base_cost = cur_book * cur_avg
        added_base_cost = src_amt_dec if src_amt_dec is not None else amt_dec
        new_total_base_cost = current_total_base_cost + added_base_cost
        new_total_native_amt = cur_book + amt_dec

        if new_total_native_amt > ZERO:
            asset.average_cost = quantize_rate_qty(
                new_total_base_cost / new_total_native_amt
            )

    asset.book_value = quantize_amount(cur_book + amt_dec)
    qty_delta = qty_chg_dec if qty_chg_dec != ZERO else amt_dec
    asset.quantity = quantize_rate_qty(cur_qty + qty_delta)


def rollback_market_transaction(asset: models.Asset, tx: models.Transaction) -> None:
    """Reverse the inventory effect of a market transaction on an asset."""
    tx_qty = to_decimal(tx.quantity_change)
    tx_amt = to_decimal(tx.amount)
    tx_pnl = to_optional_decimal(tx.realized_pnl)
    cur_book = to_decimal(asset.book_value)
    cur_qty = to_decimal(asset.quantity)

    if tx_qty > ZERO:
        if cur_qty - tx_qty < -QTY_EPSILON:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Cannot roll back purchase because held quantity "
                    "would become negative"
                ),
            )
        cost_to_reverse = abs(tx_amt)
        cur_book = cur_book - cost_to_reverse
        cur_qty = cur_qty - tx_qty
    elif tx_qty < ZERO:
        cost_restored = tx_amt - (tx_pnl if tx_pnl is not None else ZERO)
        cur_book = cur_book + cost_restored
        cur_qty = cur_qty - tx_qty

    if cur_qty > QTY_EPSILON:
        asset.quantity = quantize_rate_qty(cur_qty)
        asset.book_value = quantize_amount(cur_book)
        asset.average_cost = quantize_rate_qty(asset.book_value / asset.quantity)
        asset.status = models.AssetStatus.ACTIVE
    else:
        asset.quantity = ZERO
        asset.book_value = ZERO
        asset.average_cost = ZERO
        asset.status = models.AssetStatus.ARCHIVED


def rollback_simple_transaction(asset: models.Asset, tx: models.Transaction) -> None:
    """Reverse the balance and FX cost-basis effect of a simple transaction."""
    tx_amt = to_decimal(tx.amount)
    tx_qty = to_decimal(tx.quantity_change)
    tx_src = to_optional_decimal(tx.source_amount)
    cur_book = to_decimal(asset.book_value)
    cur_qty = to_decimal(asset.quantity)
    cur_avg = to_decimal(asset.average_cost)

    if asset.asset_type == models.AssetType.CASH and tx_amt > ZERO:
        current_total_base_cost = cur_book * cur_avg
        removed_base_cost = tx_src if tx_src is not None else tx_amt
        new_total_base_cost = current_total_base_cost - removed_base_cost
        new_total_native_amt = cur_book - tx_amt

        if new_total_native_amt > QTY_EPSILON:
            asset.average_cost = quantize_rate_qty(
                new_total_base_cost / new_total_native_amt
            )
        else:
            asset.average_cost = ZERO

    asset.book_value = quantize_amount(cur_book - tx_amt)
    qty_delta = tx_qty if tx_qty != ZERO else tx_amt
    asset.quantity = quantize_rate_qty(cur_qty - qty_delta)
