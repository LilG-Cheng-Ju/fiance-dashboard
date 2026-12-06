"""Daily net-worth snapshot calculation and persistence service."""

import logging
from datetime import date

from sqlalchemy.orm import Session

from src import models
from src.services import market
from src.services.inventory_accounting import MARKET_ASSET_TYPES

logger = logging.getLogger(__name__)


class SnapshotService:
    """Service methods for computing and upserting daily net-worth snapshots."""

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
        target_date = snapshot_date or date.today()

        assets = (
            db.query(models.Asset)
            .filter(
                models.Asset.user_id == user_id,
                models.Asset.status == models.AssetStatus.ACTIVE,
            )
            .all()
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
                    current_price if current_price > 0 else asset.average_cost
                )
                native_value = asset.quantity * price_to_use
            else:
                native_value = asset.book_value

            asset_currency = asset.currency.upper()
            if asset_currency not in fx_rates:
                try:
                    fx_rates[asset_currency] = market.get_exchange_rate(
                        asset_currency, base_currency
                    )
                except Exception as exc:
                    # Abort snapshot creation rather than saving 1:1 foreign values.
                    logger.error(
                        "Aborting snapshot for user %s (%s->%s FX failure): %s",
                        user_id,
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

        existing_snapshot = (
            db.query(models.AssetSnapshot)
            .filter(
                models.AssetSnapshot.user_id == user_id,
                models.AssetSnapshot.snapshot_date == target_date,
            )
            .first()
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
