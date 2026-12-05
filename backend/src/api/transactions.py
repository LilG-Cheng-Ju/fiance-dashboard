"""Transaction creation and rollback deletion endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from src import database, models, schemas
from src.dependencies.auth import require_scope
from src.services import transaction_service

router = APIRouter(prefix="/transactions", tags=["Transactions"])


@router.post("", response_model=schemas.TransactionResponse)
def create_transaction(
    tx_in: schemas.TransactionCreate,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_scope("transactions:write"))],
) -> models.Transaction:
    """Record a new transaction for a user-owned asset."""
    return transaction_service.TransactionService.create(db, tx_in, current_user.uid)


@router.delete("/{transaction_id}")
def delete_transaction(
    transaction_id: int,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_scope("transactions:write"))],
) -> dict[str, str]:
    """Delete a user-owned transaction and roll back its balance effect."""
    return transaction_service.TransactionService.delete(
        db, transaction_id, current_user.uid
    )
