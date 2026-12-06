"""Transaction recording, querying, and atomic rollback deletion."""

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from src import models, schemas
from src.core.time import utcnow
from src.services.funding_ledger import apply_funding_credit, apply_funding_deduction
from src.services.inventory_accounting import (
    MARKET_ASSET_TYPES,
    apply_market_transaction,
    apply_simple_transaction,
    rollback_market_transaction,
    rollback_simple_transaction,
)

INFLOW_LINKED_TYPES: frozenset[models.TransactionType] = frozenset(
    {
        models.TransactionType.SELL,
        models.TransactionType.WITHDRAW,
    }
)


class TransactionService:
    """Service methods for asset-scoped transaction history and mutations."""

    @staticmethod
    def get_by_asset_id(
        db: Session,
        asset_id: int,
        current_user: str,
        limit: int = 20,
    ) -> list[models.Transaction]:
        """Return recent transactions for a user-owned asset."""
        asset = db.scalar(
            select(models.Asset).where(
                models.Asset.id == asset_id,
                models.Asset.user_id == current_user,
            )
        )
        if not asset:
            raise HTTPException(status_code=404, detail="Asset not found")

        safe_limit = max(1, min(limit, 500))
        return list(
            db.scalars(
                select(models.Transaction)
                .where(
                    models.Transaction.asset_id == asset_id,
                    models.Transaction.user_id == current_user,
                )
                .order_by(
                    models.Transaction.transaction_date.desc(),
                    models.Transaction.id.desc(),
                )
                .limit(safe_limit)
            ).all()
        )

    @staticmethod
    def create(
        db: Session,
        tx_in: schemas.TransactionCreate,
        current_user: str,
    ) -> models.Transaction:
        """Record a transaction, apply linked transfer if set, and update asset."""
        asset = db.scalar(
            select(models.Asset).where(
                models.Asset.id == tx_in.asset_id,
                models.Asset.user_id == current_user,
            )
        )
        if not asset:
            raise HTTPException(status_code=404, detail="Asset not found")

        try:
            tx_date = tx_in.transaction_date or utcnow()
            related_tx_id = tx_in.related_transaction_id

            if tx_in.source_asset_id:
                transfer_amount = (
                    tx_in.source_amount if tx_in.source_amount else abs(tx_in.amount)
                )
                if tx_in.transaction_type in INFLOW_LINKED_TYPES:
                    related_tx_id = apply_funding_credit(
                        db,
                        source_asset_id=tx_in.source_asset_id,
                        target_asset_id=asset.id,
                        target_name=asset.name,
                        current_user=current_user,
                        credit_amount=transfer_amount,
                        tx_date=tx_date,
                        origin_currency=asset.currency,
                        origin_amount=tx_in.amount,
                        note=f"交易入帳: {asset.name}",
                    )
                else:
                    related_tx_id = apply_funding_deduction(
                        db,
                        source_asset_id=tx_in.source_asset_id,
                        target_asset_id=asset.id,
                        target_name=asset.name,
                        current_user=current_user,
                        deduct_amount=transfer_amount,
                        tx_date=tx_date,
                        note=f"交易扣款: {asset.name}",
                    )

            realized_pnl: float | None = None
            if asset.asset_type in MARKET_ASSET_TYPES:
                realized_pnl = apply_market_transaction(
                    asset, tx_in.amount, tx_in.quantity_change
                )
            else:
                apply_simple_transaction(
                    asset, tx_in.amount, tx_in.quantity_change, tx_in.source_amount
                )

            db_tx = models.Transaction(
                asset_id=tx_in.asset_id,
                user_id=current_user,
                transaction_type=tx_in.transaction_type,
                amount=tx_in.amount,
                quantity_change=tx_in.quantity_change,
                price_at_transaction=tx_in.price_at_transaction,
                exchange_rate=tx_in.exchange_rate,
                source_amount=tx_in.source_amount,
                source_currency=tx_in.source_currency,
                balance_after=asset.book_value,
                realized_pnl=realized_pnl,
                related_transaction_id=related_tx_id,
                note=tx_in.note,
                transaction_date=tx_date,
            )

            db.add(db_tx)
            db.commit()
            db.refresh(db_tx)
            return db_tx
        except Exception:
            db.rollback()
            raise

    @staticmethod
    def _delete_in_session(
        db: Session,
        transaction_id: int,
        current_user: str,
        *,
        visited: set[int],
    ) -> None:
        if transaction_id in visited:
            return
        visited.add(transaction_id)

        tx = db.scalar(
            select(models.Transaction)
            .join(models.Asset)
            .where(
                models.Transaction.id == transaction_id,
                models.Asset.user_id == current_user,
                models.Transaction.user_id == current_user,
            )
        )
        if not tx or tx.asset is None:
            raise HTTPException(status_code=404, detail="Transaction not found")

        if tx.related_transaction_id and tx.related_transaction_id not in visited:
            related_tx = db.scalar(
                select(models.Transaction).where(
                    models.Transaction.id == tx.related_transaction_id,
                    models.Transaction.user_id == current_user,
                )
            )
            if related_tx:
                TransactionService._delete_in_session(
                    db, related_tx.id, current_user, visited=visited
                )

        asset = tx.asset
        if asset.asset_type in MARKET_ASSET_TYPES:
            rollback_market_transaction(asset, tx)
        else:
            rollback_simple_transaction(asset, tx)

        db.delete(tx)

    @staticmethod
    def delete(
        db: Session,
        transaction_id: int,
        current_user: str,
    ) -> dict[str, str]:
        """Delete a transaction and its linked transfer atomically with rollback."""
        try:
            TransactionService._delete_in_session(
                db, transaction_id, current_user, visited=set()
            )
            db.commit()
            return {"message": "Transaction deleted and asset balance rolled back"}
        except Exception:
            db.rollback()
            raise
