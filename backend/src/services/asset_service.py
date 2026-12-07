"""Asset lifecycle management and asynchronous logo enrichment."""

import logging
from collections.abc import Callable

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from src import models, schemas
from src.core.decimal_utils import (
    ONE,
    ZERO,
    quantize_amount,
    quantize_rate_qty,
    to_decimal,
    to_optional_decimal,
)
from src.core.time import utcnow
from src.database import SessionLocal
from src.services.funding_ledger import apply_funding_deduction
from src.services.inventory_accounting import (
    MARKET_ASSET_TYPES,
    compute_initial_valuation,
    rollback_market_transaction,
    rollback_simple_transaction,
)
from src.services.market import get_stock_profile, sanitize_external_http_url

logger = logging.getLogger(__name__)


class AssetService:
    """Service methods for user-scoped asset CRUD and logo enrichment."""

    @staticmethod
    def get_assets(db: Session, current_user: str) -> list[models.Asset]:
        """Return all assets owned by the given user."""
        return list(
            db.scalars(
                select(models.Asset).where(models.Asset.user_id == current_user)
            ).all()
        )

    @staticmethod
    def create_asset(
        db: Session,
        asset_in: schemas.AssetCreate,
        current_user: str,
    ) -> models.Asset:
        """Create an asset, optional funding transfer, and genesis transaction."""
        try:
            init_qty = to_decimal(asset_in.initial_quantity)
            init_cost = to_decimal(asset_in.initial_total_cost)
            rate_dec = to_optional_decimal(asset_in.exchange_rate)
            src_amt_dec = to_optional_decimal(asset_in.source_amount)

            resolved_source_currency = asset_in.source_currency
            if asset_in.source_asset_id and resolved_source_currency is None:
                source_asset = db.scalar(
                    select(models.Asset).where(
                        models.Asset.id == asset_in.source_asset_id,
                        models.Asset.user_id == current_user,
                    )
                )
                if not source_asset:
                    raise HTTPException(
                        status_code=404, detail="Source asset not found"
                    )
                resolved_source_currency = source_asset.currency

            final_quantity, final_book_value, final_avg_cost = (
                compute_initial_valuation(
                    asset_in.asset_type,
                    init_qty,
                    init_cost,
                    currency=asset_in.currency,
                    exchange_rate=rate_dec,
                    source_amount=src_amt_dec,
                    source_currency=resolved_source_currency,
                )
            )

            tx_time = asset_in.transaction_time or utcnow()
            related_tx_id: int | None = None
            if asset_in.source_asset_id:
                deduct_amount = (
                    src_amt_dec if src_amt_dec is not None else init_cost
                )
                related_tx_id = apply_funding_deduction(
                    db,
                    source_asset_id=asset_in.source_asset_id,
                    target_name=asset_in.name,
                    current_user=current_user,
                    deduct_amount=deduct_amount,
                    tx_date=tx_time,
                    note=f"扣款: 新增資產 {asset_in.name}",
                )

            meta_data = dict(asset_in.meta_data or {})
            if asset_in.symbol:
                meta_data["website"] = None
                meta_data["logo_url"] = None

            db_asset = models.Asset(
                name=asset_in.name,
                asset_type=asset_in.asset_type,
                user_id=current_user,
                symbol=asset_in.symbol,
                currency=asset_in.currency,
                quantity=final_quantity,
                book_value=final_book_value,
                average_cost=final_avg_cost,
                include_in_net_worth=asset_in.include_in_net_worth,
                meta_data=meta_data,
                status=models.AssetStatus.ACTIVE,
            )
            db.add(db_asset)
            db.flush()

            if init_cost != ZERO or init_qty != ZERO:
                if rate_dec is not None:
                    genesis_exchange_rate = quantize_rate_qty(rate_dec)
                elif (
                    asset_in.asset_type == models.AssetType.CASH
                    and asset_in.currency.upper() != "TWD"
                    and final_avg_cost > ZERO
                ):
                    genesis_exchange_rate = final_avg_cost
                else:
                    genesis_exchange_rate = ONE

                initial_tx = models.Transaction(
                    asset_id=db_asset.id,
                    transaction_type=models.TransactionType.INITIAL,
                    amount=final_book_value,
                    quantity_change=final_quantity,
                    balance_after=final_book_value,
                    note="初始餘額",
                    transaction_date=tx_time,
                    related_transaction_id=related_tx_id,
                    exchange_rate=genesis_exchange_rate,
                    source_amount=(
                        quantize_amount(src_amt_dec)
                        if src_amt_dec is not None
                        else None
                    ),
                    source_currency=resolved_source_currency,
                    user_id=current_user,
                )
                db.add(initial_tx)

            db.commit()
            db.refresh(db_asset)
            return db_asset
        except Exception:
            db.rollback()
            raise

    @staticmethod
    def update_asset(
        db: Session,
        asset_id: int,
        asset_update: schemas.AssetUpdate,
        current_user: str,
    ) -> models.Asset:
        """Update editable asset fields for an owned asset."""
        asset = db.scalar(
            select(models.Asset).where(
                models.Asset.id == asset_id,
                models.Asset.user_id == current_user,
            )
        )
        if not asset:
            raise HTTPException(status_code=404, detail="Asset not found")

        update_data = asset_update.model_dump(exclude_unset=True)
        for key, value in update_data.items():
            setattr(asset, key, value)

        db.commit()
        db.refresh(asset)
        return asset

    @staticmethod
    def delete_asset(db: Session, asset_id: int, current_user: str) -> None:
        """Delete an owned asset, roll back linked funding transfers, and cascade."""
        asset = db.scalar(
            select(models.Asset).where(
                models.Asset.id == asset_id,
                models.Asset.user_id == current_user,
            )
        )
        if not asset:
            raise HTTPException(status_code=404, detail="Asset not found")

        try:
            asset_txs = list(
                db.scalars(
                    select(models.Transaction).where(
                        models.Transaction.asset_id == asset.id,
                        models.Transaction.user_id == current_user,
                    )
                ).all()
            )
            asset_tx_ids = {tx.id for tx in asset_txs}
            linked_ids = {
                tx.related_transaction_id
                for tx in asset_txs
                if tx.related_transaction_id is not None
                and tx.related_transaction_id not in asset_tx_ids
            }

            for linked_id in linked_ids:
                linked_tx = db.scalar(
                    select(models.Transaction).where(
                        models.Transaction.id == linked_id,
                        models.Transaction.user_id == current_user,
                    )
                )
                if (
                    linked_tx is None
                    or linked_tx.asset_id == asset.id
                    or linked_tx.asset is None
                ):
                    continue
                linked_asset = linked_tx.asset
                if linked_asset.asset_type in MARKET_ASSET_TYPES:
                    rollback_market_transaction(linked_asset, linked_tx)
                else:
                    rollback_simple_transaction(linked_asset, linked_tx)
                db.delete(linked_tx)

            if asset_tx_ids:
                db.execute(
                    update(models.Transaction)
                    .where(
                        models.Transaction.user_id == current_user,
                        models.Transaction.related_transaction_id.in_(asset_tx_ids),
                    )
                    .values(related_transaction_id=None)
                )

            db.delete(asset)
            db.commit()
        except Exception:
            db.rollback()
            raise

    @staticmethod
    def fetch_and_update_logo(
        asset_id: int,
        session_factory: Callable[[], Session] = SessionLocal,
    ) -> None:
        """Background task populating sanitized website and logo_url metadata."""
        db = session_factory()
        try:
            asset = db.scalar(
                select(models.Asset).where(models.Asset.id == asset_id)
            )
            if not asset or not asset.symbol:
                return

            meta_data = dict(asset.meta_data or {})
            region = str(meta_data.get("region", "US"))
            try:
                profile = get_stock_profile(asset.symbol, region)
            except Exception as exc:
                logger.warning(
                    "Failed to fetch stock profile for asset %s: %s",
                    asset_id,
                    type(exc).__name__,
                )
                return

            if not profile:
                return

            meta_data["website"] = sanitize_external_http_url(profile.get("website"))
            meta_data["logo_url"] = sanitize_external_http_url(profile.get("logo_url"))
            asset.meta_data = meta_data
            db.commit()
        finally:
            db.close()
