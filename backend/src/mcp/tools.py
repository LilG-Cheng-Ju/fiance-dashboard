"""Remote MCP tools delegating to Finance Dashboard domain services."""

import asyncio
import logging
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

from mcp.types import ToolAnnotations
from sqlalchemy.orm import Session

from src import models, schemas
from src.core.decimal_utils import ONE, ZERO, quantize_amount, to_decimal
from src.core.rate_limit import enforce_user_rate_limit
from src.core.time import app_today
from src.mcp.runtime import (
    AssetTypeLiteral,
    TransactionTypeLiteral,
    dump_model,
    json_text,
    mcp_server,
    run_in_tool_db,
    tool_session,
)
from src.services import market
from src.services.asset_service import AssetService
from src.services.inventory_accounting import MARKET_ASSET_TYPES
from src.services.snapshot_service import SnapshotService
from src.services.transaction_service import TransactionService

logger = logging.getLogger(__name__)

_READ_LOCAL_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=True,
    destructiveHint=False,
    idempotentHint=True,
    openWorldHint=False,
)
_READ_EXTERNAL_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=True,
    destructiveHint=False,
    idempotentHint=True,
    openWorldHint=True,
)
_CREATE_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=False,
    destructiveHint=False,
    idempotentHint=False,
    openWorldHint=False,
)
_UPDATE_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=False,
    destructiveHint=False,
    idempotentHint=True,
    openWorldHint=False,
)
_DELETE_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=False,
    destructiveHint=True,
    idempotentHint=True,
    openWorldHint=False,
)


@mcp_server.tool(annotations=_READ_EXTERNAL_ANNOTATIONS)
async def get_portfolio_summary(
    base_currency: str = "TWD",
    include_live_prices: bool = True,
) -> str:
    """Aggregate active assets into net worth, type breakdown, and asset list."""
    async with tool_session("assets:read") as ctx:
        if include_live_prices:
            enforce_user_rate_limit("market", ctx.user_uid, ctx.settings)

        target_currency = base_currency.strip().upper()
        if target_currency not in market.SUPPORTED_CURRENCIES:
            raise ValueError(f"Unsupported base_currency: {target_currency}")

        def _run(db: Session) -> dict[str, Any]:
            assets = [
                a
                for a in AssetService.get_assets(db, ctx.user_uid)
                if a.status != models.AssetStatus.ARCHIVED
            ]

            total_net_worth = ZERO
            breakdown_by_type: dict[str, Decimal] = {}
            asset_summaries: list[dict[str, Any]] = []
            fx_rates: dict[str, Decimal] = {target_currency: ONE}

            for asset in assets:
                is_market = asset.asset_type in MARKET_ASSET_TYPES
                avg_cost = to_decimal(asset.average_cost)
                qty = to_decimal(asset.quantity)
                book_val = to_decimal(asset.book_value)

                if is_market:
                    price_used = avg_cost
                    price_source = "average_cost"
                    if include_live_prices and asset.symbol:
                        try:
                            region = str((asset.meta_data or {}).get("region", "US"))
                            quote = market.get_stock_data(asset.symbol, region)
                            raw_price = quote.get("price")
                            if raw_price is not None:
                                live_price = to_decimal(raw_price)
                                if live_price > ZERO:
                                    price_used = live_price
                                    price_source = "live"
                        except Exception as exc:
                            logger.warning(
                                "Live quote fallback for asset %s: %s",
                                asset.id,
                                type(exc).__name__,
                            )
                            price_used = avg_cost
                            price_source = "average_cost"
                    native_value = qty * price_used
                else:
                    price_used = ONE
                    price_source = "book_value"
                    native_value = book_val

                asset_currency = asset.currency.upper()
                if asset_currency in fx_rates:
                    fx_rate = fx_rates[asset_currency]
                else:
                    try:
                        raw_rate = market.get_exchange_rate(
                            asset_currency, target_currency
                        )
                        if raw_rate is None:
                            raise ValueError(
                                f"Invalid FX rate for "
                                f"{asset_currency}->{target_currency}"
                            )
                        fx_rate = to_decimal(raw_rate)
                    except Exception as exc:
                        logger.error(
                            "Aborting portfolio summary (%s->%s FX failure): %s",
                            asset_currency,
                            target_currency,
                            type(exc).__name__,
                        )
                        raise ValueError(
                            f"Unable to fetch FX rate for "
                            f"{asset_currency}->{target_currency}"
                        ) from exc
                    if fx_rate <= ZERO:
                        raise ValueError(
                            f"Invalid FX rate for {asset_currency}->{target_currency}"
                        )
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
                        breakdown_by_type.get(type_key, ZERO) + base_value
                    )

                asset_summaries.append(
                    {
                        "id": asset.id,
                        "name": asset.name,
                        "asset_type": asset.asset_type.value,
                        "currency": asset.currency,
                        "symbol": asset.symbol,
                        "quantity": float(qty),
                        "average_cost": float(avg_cost),
                        "book_value": float(book_val),
                        "include_in_net_worth": include_flag,
                        "price_used": float(price_used),
                        "price_source": price_source,
                        "native_value": float(native_value),
                        "fx_rate_to_base": float(fx_rate),
                        "base_value": float(base_value),
                    }
                )

            return {
                "base_currency": target_currency,
                "total_net_worth": float(quantize_amount(total_net_worth)),
                "breakdown_by_type": {
                    k: float(quantize_amount(v)) for k, v in breakdown_by_type.items()
                },
                "asset_count": len(asset_summaries),
                "assets": asset_summaries,
            }

        summary = await run_in_tool_db(ctx, _run)
        return json_text(summary)


@mcp_server.tool(annotations=_READ_LOCAL_ANNOTATIONS)
async def list_assets(
    asset_type: str | None = None,
    include_archived: bool = False,
) -> str:
    """List owned assets, optionally filtered by asset_type and archived status."""
    async with tool_session("assets:read") as ctx:
        target_type: models.AssetType | None = None
        if asset_type is not None and asset_type.strip():
            target_type = models.AssetType(asset_type.strip().upper())

        def _run(db: Session) -> list[dict[str, Any]]:
            assets = AssetService.get_assets(db, ctx.user_uid)
            filtered: list[dict[str, Any]] = []
            for asset in assets:
                if not include_archived and asset.status == models.AssetStatus.ARCHIVED:
                    continue
                if target_type is not None and asset.asset_type != target_type:
                    continue
                filtered.append(dump_model(schemas.AssetResponse, asset))
            return filtered

        return json_text(await run_in_tool_db(ctx, _run))


@mcp_server.tool(annotations=_CREATE_ANNOTATIONS)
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
    exchange_rate: float | None = None,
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

        def _run(db: Session) -> dict[str, Any]:
            created = AssetService.create_asset(db, payload, ctx.user_uid)
            return dump_model(schemas.AssetResponse, created)

        return json_text(await run_in_tool_db(ctx, _run))


@mcp_server.tool(annotations=_UPDATE_ANNOTATIONS)
async def update_asset(
    asset_id: int,
    name: str | None = None,
    symbol: str | None = None,
    include_in_net_worth: bool | None = None,
    region: str | None = None,
    note: str | None = None,
) -> str:
    """Partially update editable fields or meta_data on an owned asset."""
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

        def _run(db: Session) -> dict[str, Any]:
            if region is not None or note is not None:
                existing = next(
                    (
                        a
                        for a in AssetService.get_assets(db, ctx.user_uid)
                        if a.id == asset_id
                    ),
                    None,
                )
                merged_meta = dict((existing.meta_data if existing else None) or {})
                if region is not None:
                    cleaned_region = region.strip().upper()
                    if cleaned_region:
                        merged_meta["region"] = cleaned_region
                    else:
                        merged_meta.pop("region", None)
                if note is not None:
                    merged_meta["note"] = note
                patch["meta_data"] = merged_meta

            payload = schemas.AssetUpdate(**patch)
            updated = AssetService.update_asset(db, asset_id, payload, ctx.user_uid)
            return dump_model(schemas.AssetResponse, updated)

        return json_text(await run_in_tool_db(ctx, _run))


@mcp_server.tool(annotations=_DELETE_ANNOTATIONS)
async def delete_asset(asset_id: int) -> str:
    """Permanently delete an owned asset, roll back linked transfers, and cascade."""
    async with tool_session("assets:write") as ctx:

        def _run(db: Session) -> dict[str, Any]:
            AssetService.delete_asset(db, asset_id, ctx.user_uid)
            return {
                "deleted_asset_id": asset_id,
                "message": "Asset and associated transactions deleted",
            }

        return json_text(await run_in_tool_db(ctx, _run))


@mcp_server.tool(annotations=_READ_LOCAL_ANNOTATIONS)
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
            else app_today()
        )
        resolved_start = (
            date.fromisoformat(start_date.strip())
            if start_date is not None and start_date.strip()
            else resolved_end - timedelta(days=365)
        )
        safe_limit = max(1, min(limit, 500))

        def _run(db: Session) -> list[dict[str, Any]]:
            rows = SnapshotService.list_snapshots(
                db,
                ctx.user_uid,
                resolved_start,
                resolved_end,
                descending=True,
                limit=safe_limit,
            )
            return [
                dump_model(schemas.AssetSnapshotResponse, row)
                for row in reversed(rows)
            ]

        return json_text(await run_in_tool_db(ctx, _run))


@mcp_server.tool(annotations=_UPDATE_ANNOTATIONS)
async def capture_snapshot(snapshot_date: str | None = None) -> str:
    """Compute and upsert the daily net-worth snapshot for the authenticated user."""
    async with tool_session("assets:write", rate_limit_bucket="market") as ctx:
        target_date = (
            date.fromisoformat(snapshot_date.strip())
            if snapshot_date is not None and snapshot_date.strip()
            else app_today()
        )

        def _run(db: Session) -> dict[str, Any]:
            uid = ctx.user_uid
            net_worth = SnapshotService.create_daily_snapshot(db, uid, target_date)
            snapshot = SnapshotService.get_snapshot_for_date(db, uid, target_date)
            if snapshot is not None:
                return dump_model(schemas.AssetSnapshotResponse, snapshot)
            return {
                "snapshot_date": target_date.isoformat(),
                "total_net_worth": net_worth,
                "breakdown": {},
            }

        return json_text(await run_in_tool_db(ctx, _run))


@mcp_server.tool(annotations=_READ_LOCAL_ANNOTATIONS)
async def list_asset_transactions(
    asset_id: int,
    limit: int = 50,
) -> str:
    """List recent ledger transactions for an owned asset."""
    async with tool_session("transactions:read") as ctx:
        safe_limit = max(1, min(limit, 500))

        def _run(db: Session) -> list[dict[str, Any]]:
            txs = TransactionService.get_by_asset_id(
                db, asset_id, ctx.user_uid, safe_limit
            )
            return [dump_model(schemas.TransactionResponse, tx) for tx in txs]

        return json_text(await run_in_tool_db(ctx, _run))


@mcp_server.tool(annotations=_CREATE_ANNOTATIONS)
async def add_transaction(
    asset_id: int,
    transaction_type: TransactionTypeLiteral,
    amount: float,
    quantity_change: float = 0.0,
    price_at_transaction: float | None = None,
    exchange_rate: float | None = None,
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

        def _run(db: Session) -> dict[str, Any]:
            tx = TransactionService.create(db, payload, ctx.user_uid)
            return dump_model(schemas.TransactionResponse, tx)

        return json_text(await run_in_tool_db(ctx, _run))


@mcp_server.tool(annotations=_DELETE_ANNOTATIONS)
async def delete_transaction(transaction_id: int) -> str:
    """Delete an owned transaction and roll back its balance and linked transfers."""
    async with tool_session("transactions:write") as ctx:

        def _run(db: Session) -> dict[str, Any]:
            result = TransactionService.delete(db, transaction_id, ctx.user_uid)
            return {"deleted_transaction_id": transaction_id, **result}

        return json_text(await run_in_tool_db(ctx, _run))


@mcp_server.tool(annotations=_READ_EXTERNAL_ANNOTATIONS)
async def get_stock_price(ticker: str, region: str = "US") -> str:
    """Fetch live market quote and currency for a stock, ETF, crypto, or gold ticker."""
    async with tool_session("assets:read", rate_limit_bucket="market"):
        cleaned_ticker = ticker.strip()
        if not cleaned_ticker:
            raise ValueError("ticker must not be empty")
        cleaned_region = region.strip().upper() or "US"
        data = await asyncio.to_thread(
            market.get_stock_data, cleaned_ticker, cleaned_region
        )
        return json_text(
            {
                "ticker": data["symbol"],
                "price": data["price"],
                "currency": data["currency"],
                "region": cleaned_region,
            }
        )


@mcp_server.tool(annotations=_READ_EXTERNAL_ANNOTATIONS)
async def get_exchange_rate(
    from_currency: str,
    to_currency: str = "TWD",
) -> str:
    """Fetch live cross exchange rate between two supported currencies."""
    async with tool_session("assets:read", rate_limit_bucket="market"):
        from_code = from_currency.strip().upper()
        to_code = to_currency.strip().upper()
        rate = await asyncio.to_thread(market.get_exchange_rate, from_code, to_code)
        return json_text(
            {
                "from_currency": from_code,
                "to_currency": to_code,
                "rate": rate,
            }
        )


@mcp_server.tool(annotations=_READ_LOCAL_ANNOTATIONS)
async def get_user_profile() -> str:
    """Return the authenticated user's profile and account role."""
    async with tool_session("assets:read") as ctx:
        return json_text(ctx.user_profile)
