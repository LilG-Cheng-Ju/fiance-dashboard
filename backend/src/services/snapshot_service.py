"""Daily net-worth snapshot calculation and persistence service."""

import logging
import math
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from src import models
from src.core.time import app_today
from src.services import market
from src.services.inventory_accounting import MARKET_ASSET_TYPES

logger = logging.getLogger(__name__)


class SnapshotService:
    """Service methods for computing, upserting, and querying daily snapshots."""

    @staticmethod
    def list_snapshots(
        db: Session,
        user_id: str,
        start_date: date,
        end_date: date,
        *,
        descending: bool = False,
        limit: int | None = None,
    ) -> list[models.AssetSnapshot]:
        """Return historical daily snapshots for a user within an inclusive range."""
        order_col = (
            models.AssetSnapshot.snapshot_date.desc()
            if descending
            else models.AssetSnapshot.snapshot_date.asc()
        )
        stmt = (
            select(models.AssetSnapshot)
            .where(
                models.AssetSnapshot.user_id == user_id,
                models.AssetSnapshot.snapshot_date >= start_date,
                models.AssetSnapshot.snapshot_date <= end_date,
            )
            .order_by(order_col)
        )
        if limit is not None:
            stmt = stmt.limit(limit)
        return list(db.scalars(stmt).all())

    @staticmethod
    def get_snapshot_for_date(
        db: Session,
        user_id: str,
        snapshot_date: date,
    ) -> models.AssetSnapshot | None:
        """Fetch a single daily snapshot for a user and date if present."""
        return db.scalar(
            select(models.AssetSnapshot).where(
                models.AssetSnapshot.user_id == user_id,
                models.AssetSnapshot.snapshot_date == snapshot_date,
            )
        )

    @staticmethod
    def capture_all_users_snapshots(
        db: Session,
        snapshot_date: date,
    ) -> dict[str, int]:
        """Compute daily snapshots for all active users and return aggregate counts."""
        user_ids = list(
            db.scalars(
                select(models.User.uid).where(models.User.is_active.is_(True))
            ).all()
        )
        total = len(user_ids)
        succeeded = 0
        failed = 0

        logger.info("Starting daily snapshot batch for %d users", total)
        for uid in user_ids:
            try:
                SnapshotService.create_daily_snapshot(db, uid, snapshot_date)
                succeeded += 1
            except Exception as exc:
                db.rollback()
                failed += 1
                logger.warning(
                    "Snapshot generation failed in batch (%s)", type(exc).__name__
                )

        logger.info(
            "Daily snapshot batch completed: total=%d succeeded=%d failed=%d",
            total,
            succeeded,
            failed,
        )
        return {"total": total, "succeeded": succeeded, "failed": failed}

    @staticmethod
    def create_daily_snapshot(
        db: Session,
        user_id: str,
        snapshot_date: date | None = None,
    ) -> float:
        """Compute and upsert the daily asset snapshot for a user.

        total_net_worth includes only assets with include_in_net_worth=True.
        breakdown always includes liabilities alongside included assets to
        preserve historical debt trend tracking.
        """
        target_date = snapshot_date or app_today()

        assets = list(
            db.scalars(
                select(models.Asset).where(
                    models.Asset.user_id == user_id,
                    models.Asset.status == models.AssetStatus.ACTIVE,
                )
            ).all()
        )

        total_net_worth = 0.0
        breakdown: dict[str, float] = {}
        base_currency = "TWD"
        fx_rates: dict[str, float] = {base_currency: 1.0}

        for asset in assets:
            is_market_asset = asset.asset_type in MARKET_ASSET_TYPES

            current_price = 1.0
            if is_market_asset:
                if asset.symbol:
                    try:
                        region = str((asset.meta_data or {}).get("region", "US"))
                        quote = market.get_stock_data(asset.symbol, region)
                        current_price = float(quote.get("price", 0.0))
                    except Exception as exc:
                        # Fall back to cost basis when live quotes are unavailable.
                        logger.warning(
                            "Quote fallback for asset %s (%s): %s",
                            asset.id,
                            asset.symbol,
                            type(exc).__name__,
                        )
                        current_price = asset.average_cost
                else:
                    current_price = asset.average_cost

            if is_market_asset:
                price_to_use = (
                    current_price
                    if math.isfinite(current_price) and current_price > 0
                    else asset.average_cost
                )
                native_value = asset.quantity * price_to_use
            else:
                native_value = asset.book_value

            asset_currency = asset.currency.upper()
            if asset_currency not in fx_rates:
                try:
                    rate = float(
                        market.get_exchange_rate(asset_currency, base_currency)
                    )
                    if not math.isfinite(rate) or rate <= 0:
                        raise ValueError(
                            f"Invalid FX rate for {asset_currency}->{base_currency}"
                        )
                    fx_rates[asset_currency] = rate
                except Exception as exc:
                    # Abort snapshot creation rather than saving 1:1 foreign values.
                    logger.error(
                        "Aborting snapshot (%s->%s FX failure): %s",
                        asset_currency,
                        base_currency,
                        type(exc).__name__,
                    )
                    raise

            exchange_rate = fx_rates[asset_currency]
            base_market_value = native_value * exchange_rate

            if asset.include_in_net_worth:
                total_net_worth += base_market_value

            is_liability_type = asset.asset_type in {
                models.AssetType.LIABILITY,
                models.AssetType.CREDIT_CARD,
            }
            if asset.include_in_net_worth or is_liability_type:
                asset_type_key = asset.asset_type.value
                breakdown[asset_type_key] = (
                    breakdown.get(asset_type_key, 0.0) + base_market_value
                )

        existing_snapshot = SnapshotService.get_snapshot_for_date(
            db, user_id, target_date
        )

        if existing_snapshot:
            existing_snapshot.total_net_worth = total_net_worth
            existing_snapshot.breakdown = breakdown
        else:
            db.add(
                models.AssetSnapshot(
                    user_id=user_id,
                    snapshot_date=target_date,
                    total_net_worth=total_net_worth,
                    breakdown=breakdown,
                )
            )

        db.commit()
        return total_net_worth
