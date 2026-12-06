"""Inventory and simple-balance accounting helpers for asset valuations."""

from fastapi import HTTPException

from src import models

_QTY_EPSILON = 1e-6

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
    initial_quantity: float,
    initial_total_cost: float,
) -> tuple[float, float, float]:
    """Compute initial (quantity, book_value, average_cost) for a new asset."""
    final_quantity = initial_quantity
    final_avg_cost = (
        initial_total_cost / final_quantity if final_quantity != 0 else 1.0
    )

    if asset_type in SIMPLE_ASSET_TYPES:
        final_book_value = final_quantity
    else:
        final_book_value = initial_total_cost

    return final_quantity, final_book_value, final_avg_cost


def apply_market_transaction(
    asset: models.Asset,
    amount: float,
    quantity_change: float,
) -> float | None:
    """Apply a market-asset buy/sell mutation and return realized PnL if sold."""
    realized_pnl: float | None = None

    if quantity_change > 0:
        cost_added = abs(amount)
        new_total_cost = asset.book_value + cost_added
        new_quantity = asset.quantity + quantity_change

        asset.book_value = new_total_cost
        asset.quantity = new_quantity
        asset.average_cost = (
            new_total_cost / new_quantity if new_quantity > 0 else 0.0
        )

        if asset.status == models.AssetStatus.ARCHIVED:
            asset.status = models.AssetStatus.ACTIVE
    elif quantity_change < 0:
        sell_qty = abs(quantity_change)
        if sell_qty > asset.quantity + _QTY_EPSILON:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Cannot sell {sell_qty} units; "
                    f"only {asset.quantity} available"
                ),
            )

        remaining_qty = asset.quantity - sell_qty
        if remaining_qty <= _QTY_EPSILON:
            # Treat full-position liquidation within epsilon as exact zero-out
            # so book_value and realized_pnl stay reconcilable on rollback.
            cost_removed = asset.book_value
            realized_pnl = amount - cost_removed
            asset.book_value = 0.0
            asset.quantity = 0.0
            asset.status = models.AssetStatus.ARCHIVED
        else:
            cost_removed = sell_qty * asset.average_cost
            realized_pnl = amount - cost_removed
            asset.book_value -= cost_removed
            asset.quantity = remaining_qty

    return realized_pnl


def apply_simple_transaction(
    asset: models.Asset,
    amount: float,
    quantity_change: float,
    source_amount: float | None,
) -> None:
    """Apply a cash, pending, credit card, or liability balance mutation."""
    if asset.asset_type == models.AssetType.CASH and amount > 0:
        current_total_base_cost = asset.book_value * asset.average_cost
        added_base_cost = source_amount if source_amount is not None else amount
        new_total_base_cost = current_total_base_cost + added_base_cost
        new_total_native_amt = asset.book_value + amount

        if new_total_native_amt > 0:
            asset.average_cost = new_total_base_cost / new_total_native_amt

    asset.book_value += amount
    asset.quantity += quantity_change if quantity_change != 0 else amount


def rollback_market_transaction(asset: models.Asset, tx: models.Transaction) -> None:
    """Reverse the inventory effect of a market transaction on an asset."""
    if tx.quantity_change > 0:
        if asset.quantity - tx.quantity_change < -_QTY_EPSILON:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Cannot roll back purchase because held quantity "
                    "would become negative"
                ),
            )
        cost_to_reverse = abs(tx.amount)
        asset.book_value -= cost_to_reverse
        asset.quantity -= tx.quantity_change
    elif tx.quantity_change < 0:
        cost_restored = tx.amount - (tx.realized_pnl if tx.realized_pnl else 0.0)
        asset.book_value += cost_restored
        asset.quantity -= tx.quantity_change

    if asset.quantity > _QTY_EPSILON:
        asset.average_cost = asset.book_value / asset.quantity
        asset.status = models.AssetStatus.ACTIVE
    else:
        asset.quantity = 0.0
        asset.book_value = 0.0
        asset.average_cost = 0.0
        asset.status = models.AssetStatus.ARCHIVED


def rollback_simple_transaction(asset: models.Asset, tx: models.Transaction) -> None:
    """Reverse the balance and FX cost-basis effect of a simple transaction."""
    if asset.asset_type == models.AssetType.CASH and tx.amount > 0:
        current_total_base_cost = asset.book_value * asset.average_cost
        removed_base_cost = (
            tx.source_amount if tx.source_amount is not None else tx.amount
        )
        new_total_base_cost = current_total_base_cost - removed_base_cost
        new_total_native_amt = asset.book_value - tx.amount

        if new_total_native_amt > _QTY_EPSILON:
            asset.average_cost = new_total_base_cost / new_total_native_amt
        else:
            asset.average_cost = 0.0

    asset.book_value -= tx.amount
    qty_delta = tx.quantity_change if tx.quantity_change != 0 else tx.amount
    asset.quantity -= qty_delta
