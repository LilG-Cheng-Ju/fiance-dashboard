"""Remote MCP tools delegating to Finance Dashboard domain services."""

import asyncio
import logging
from datetime import date, datetime, timedelta
from typing import Any

from src import models, schemas
from src.mcp.runtime import (
    AssetTypeLiteral,
    TransactionTypeLiteral,
    dump_model,
    json_text,
    mcp_server,
    tool_session,
)
from src.services import market
from src.services.asset_service import AssetService
from src.services.inventory_accounting import MARKET_ASSET_TYPES
from src.services.snapshot_service import SnapshotService
from src.services.transaction_service import TransactionService

logger = logging.getLogger(__name__)


@mcp_server.tool()
async def get_portfolio_summary(
    base_currency: str = "TWD",
    include_live_prices: bool = True,
) -> str:
    """Aggregate active assets into net worth, type breakdown, and asset list."""
    async with tool_session("assets:read") as ctx:
        target_currency = base_currency.strip().upper()
        if target_currency not in market.SUPPORTED_CURRENCIES:
            raise ValueError(f"Unsupported base_currency: {target_currency}")

        def _run() -> dict[str, Any]:
            assets = [
                a
                for a in AssetService.get_assets(ctx.db, ctx.auth_ctx.user.uid)
                if a.status != models.AssetStatus.ARCHIVED
            ]

            total_net_worth = 0.0
            breakdown_by_type: dict[str, float] = {}
            asset_summaries: list[dict[str, Any]] = []
            fx_rates: dict[str, float] = {target_currency: 1.0}

            for asset in assets:
                is_market = asset.asset_type in MARKET_ASSET_TYPES
                if is_market:
                    price_used = asset.average_cost
                    price_source = "average_cost"
                    if include_live_prices and asset.symbol:
                        try:
                            region = str((asset.meta_data or {}).get("region", "US"))
                            quote = market.get_stock_data(asset.symbol, region)
                            live_price = float(quote.get("price", 0.0))
                            if live_price > 0:
                                price_used = live_price
                                price_source = "live"
                        except Exception as exc:
                            logger.warning(
                                "Live quote fallback for asset %s: %s",
                                asset.id,
                                type(exc).__name__,
                            )
                            price_used = asset.average_cost
                            price_source = "average_cost"
                    native_value = asset.quantity * price_used
                else:
                    price_used = 1.0
                    price_source = "book_value"
                    native_value = asset.book_value

                asset_currency = asset.currency.upper()
                if asset_currency in fx_rates:
                    fx_rate = fx_rates[asset_currency]
                else:
                    try:
                        fx_rate = float(
                            market.get_exchange_rate(asset_currency, target_currency)
                        )
                    except Exception as exc:
                        logger.warning(
                            "Live FX fallback (%s -> %s): %s",
                            asset_currency,
                            target_currency,
                            type(exc).__name__,
                        )
                        fx_rate = 1.0
                    fx_rates[asset_currency] = fx_rate

                base_value = native_value * fx_rate
                include_flag = bool(asset.include_in_net_worth)
                if include_flag:
                    total_net_worth += base_value

                is_liability_type = asset.asset_type in {
                    models.AssetType.LIABILITY,
                    models.AssetType.CREDIT_CARD,
                }
                if include_flag or is_liability_type:
                    type_key = asset.asset_type.value
                    breakdown_by_type[type_key] = (
                        breakdown_by_type.get(type_key, 0.0) + base_value
                    )

                asset_summaries.append(
                    {
                        "id": asset.id,
                        "name": asset.name,
                        "asset_type": asset.asset_type.value,
                        "currency": asset.currency,
                        "symbol": asset.symbol,
                        "quantity": asset.quantity,
                        "average_cost": asset.average_cost,
                        "book_value": asset.book_value,
                        "include_in_net_worth": include_flag,
                        "price_used": price_used,
                        "price_source": price_source,
                        "native_value": native_value,
                        "fx_rate_to_base": fx_rate,
                        "base_value": base_value,
                    }
                )

            return {
                "base_currency": target_currency,
                "total_net_worth": total_net_worth,
                "breakdown_by_type": breakdown_by_type,
                "asset_count": len(asset_summaries),
                "assets": asset_summaries,
            }

        summary = await asyncio.to_thread(_run)
        return json_text(summary)


@mcp_server.tool()
async def list_assets(
    asset_type: str | None = None,
    include_archived: bool = False,
) -> str:
    """List owned assets, optionally filtered by asset_type and archived status."""
    async with tool_session("assets:read") as ctx:
        target_type: models.AssetType | None = None
        if asset_type is not None and asset_type.strip():
            target_type = models.AssetType(asset_type.strip().upper())

        def _run() -> list[dict[str, Any]]:
            assets = AssetService.get_assets(ctx.db, ctx.auth_ctx.user.uid)
            filtered: list[dict[str, Any]] = []
            for asset in assets:
                if not include_archived and asset.status == models.AssetStatus.ARCHIVED:
                    continue
                if target_type is not None and asset.asset_type != target_type:
                    continue
                filtered.append(dump_model(schemas.AssetResponse, asset))
            return filtered

        return json_text(await asyncio.to_thread(_run))


@mcp_server.tool()
async def create_asset(
    name: str,
    asset_type: AssetTypeLiteral,
    currency: str = "TWD",
    symbol: str | None = None,
    initial_quantity: float = 0.0,
    initial_total_cost: float = 0.0,
    include_in_net_worth: bool = True,
    region: str | None = None,
    note: str | None = None,
    source_asset_id: int | None = None,
    source_amount: float | None = None,
    exchange_rate: float = 1.0,
) -> str:
    """Create an asset and optional genesis transaction or funding deduction."""
    async with tool_session("assets:write") as ctx:
        meta_data: dict[str, Any] = {}
        if region is not None and region.strip():
            meta_data["region"] = region.strip().upper()
        if note is not None:
            meta_data["note"] = note

        payload = schemas.AssetCreate(
            name=name,
            asset_type=models.AssetType(asset_type),
            currency=currency.strip().upper(),
            symbol=symbol,
            initial_quantity=initial_quantity,
            initial_total_cost=initial_total_cost,
            include_in_net_worth=include_in_net_worth,
            source_asset_id=source_asset_id,
            source_amount=source_amount,
            exchange_rate=exchange_rate,
            meta_data=meta_data,
        )

        def _run() -> dict[str, Any]:
            created = AssetService.create_asset(
                ctx.db, payload, ctx.auth_ctx.user.uid
            )
            return dump_model(schemas.AssetResponse, created)

        return json_text(await asyncio.to_thread(_run))


@mcp_server.tool()
async def update_asset(
    asset_id: int,
    name: str | None = None,
    symbol: str | None = None,
    include_in_net_worth: bool | None = None,
) -> str:
    """Partially update editable fields on an owned asset."""
    async with tool_session("assets:write") as ctx:
        patch: dict[str, Any] = {
            k: v
            for k, v in {
                "name": name,
                "symbol": symbol,
                "include_in_net_worth": include_in_net_worth,
            }.items()
            if v is not None
        }
        payload = schemas.AssetUpdate(**patch)

        def _run() -> dict[str, Any]:
            updated = AssetService.update_asset(
                ctx.db, asset_id, payload, ctx.auth_ctx.user.uid
            )
            return dump_model(schemas.AssetResponse, updated)

        return json_text(await asyncio.to_thread(_run))


@mcp_server.tool()
async def list_snapshots(
    start_date: str | None = None,
    end_date: str | None = None,
    limit: int = 90,
) -> str:
    """Fetch historical daily net-worth snapshots for an optional date range."""
    async with tool_session("snapshots:read") as ctx:
        resolved_end = (
            date.fromisoformat(end_date.strip())
            if end_date is not None and end_date.strip()
            else date.today()
        )
        resolved_start = (
            date.fromisoformat(start_date.strip())
            if start_date is not None and start_date.strip()
            else resolved_end - timedelta(days=365)
        )
        safe_limit = max(1, min(limit, 500))

        def _run() -> list[dict[str, Any]]:
            rows = (
                ctx.db.query(models.AssetSnapshot)
                .filter(
                    models.AssetSnapshot.user_id == ctx.auth_ctx.user.uid,
                    models.AssetSnapshot.snapshot_date >= resolved_start,
                    models.AssetSnapshot.snapshot_date <= resolved_end,
                )
                .order_by(models.AssetSnapshot.snapshot_date.desc())
                .limit(safe_limit)
                .all()
            )
            return [
                dump_model(schemas.AssetSnapshotResponse, row)
                for row in reversed(rows)
            ]

        return json_text(await asyncio.to_thread(_run))


@mcp_server.tool()
async def capture_snapshot(snapshot_date: str | None = None) -> str:
    """Compute and upsert the daily net-worth snapshot for the authenticated user."""
    async with tool_session("assets:write") as ctx:
        target_date = (
            date.fromisoformat(snapshot_date.strip())
            if snapshot_date is not None and snapshot_date.strip()
            else date.today()
        )

        def _run() -> dict[str, Any]:
            uid = ctx.auth_ctx.user.uid
            net_worth = SnapshotService.create_daily_snapshot(
                ctx.db, uid, target_date
            )
            snapshot = (
                ctx.db.query(models.AssetSnapshot)
                .filter(
                    models.AssetSnapshot.user_id == uid,
                    models.AssetSnapshot.snapshot_date == target_date,
                )
                .first()
            )
            if snapshot is not None:
                return dump_model(schemas.AssetSnapshotResponse, snapshot)
            return {
                "snapshot_date": target_date.isoformat(),
                "total_net_worth": net_worth,
                "breakdown": {},
            }

        return json_text(await asyncio.to_thread(_run))


@mcp_server.tool()
async def list_asset_transactions(
    asset_id: int,
    limit: int = 50,
) -> str:
    """List recent ledger transactions for an owned asset."""
    async with tool_session("transactions:read") as ctx:
        safe_limit = max(1, min(limit, 500))

        def _run() -> list[dict[str, Any]]:
            txs = TransactionService.get_by_asset_id(
                ctx.db, asset_id, ctx.auth_ctx.user.uid, safe_limit
            )
            return [dump_model(schemas.TransactionResponse, tx) for tx in txs]

        return json_text(await asyncio.to_thread(_run))


@mcp_server.tool()
async def add_transaction(
    asset_id: int,
    transaction_type: TransactionTypeLiteral,
    amount: float,
    quantity_change: float = 0.0,
    price_at_transaction: float | None = None,
    exchange_rate: float = 1.0,
    source_asset_id: int | None = None,
    source_amount: float | None = None,
    source_currency: str | None = None,
    note: str | None = None,
    transaction_date: str | None = None,
) -> str:
    """Record a transaction on an owned asset and update cost basis/balances."""
    async with tool_session("transactions:write") as ctx:
        parsed_tx_date = (
            datetime.fromisoformat(transaction_date.strip())
            if transaction_date is not None and transaction_date.strip()
            else None
        )
        payload = schemas.TransactionCreate(
            asset_id=asset_id,
            transaction_type=models.TransactionType(transaction_type),
            amount=amount,
            quantity_change=quantity_change,
            price_at_transaction=price_at_transaction,
            transaction_date=parsed_tx_date,
            exchange_rate=exchange_rate,
            source_asset_id=source_asset_id,
            source_amount=source_amount,
            source_currency=(
                source_currency.strip().upper()
                if source_currency is not None and source_currency.strip()
                else None
            ),
            note=note,
        )

        def _run() -> dict[str, Any]:
            tx = TransactionService.create(ctx.db, payload, ctx.auth_ctx.user.uid)
            return dump_model(schemas.TransactionResponse, tx)

        return json_text(await asyncio.to_thread(_run))
