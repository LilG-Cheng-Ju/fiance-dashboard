"""Asset CRUD and asset-scoped transaction query endpoints."""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Query, status
from sqlalchemy.orm import Session

from src import database, models, schemas
from src.dependencies.auth import require_scope
from src.services import asset_service, transaction_service

router = APIRouter(prefix="/assets", tags=["Assets"])


@router.get("/", response_model=list[schemas.AssetResponse])
def read_assets(
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_scope("assets:read"))],
) -> list[models.Asset]:
    """List all assets belonging to the authenticated user."""
    return asset_service.AssetService.get_assets(db, current_user.uid)


@router.post(
    "/", response_model=schemas.AssetResponse, status_code=status.HTTP_201_CREATED
)
def create_asset(
    asset_in: schemas.AssetCreate,
    background_tasks: BackgroundTasks,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_scope("assets:write"))],
) -> models.Asset:
    """Create a new asset and schedule logo enrichment for stock symbols."""
    asset = asset_service.AssetService.create_asset(db, asset_in, current_user.uid)
    if asset.symbol:
        background_tasks.add_task(
            asset_service.AssetService.fetch_and_update_logo, asset.id
        )
    return asset


@router.patch("/{asset_id}", response_model=schemas.AssetResponse)
def update_asset(
    asset_id: int,
    asset_update: schemas.AssetUpdate,
    background_tasks: BackgroundTasks,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_scope("assets:write"))],
) -> models.Asset:
    """Update editable fields on an owned asset."""
    asset = asset_service.AssetService.update_asset(
        db, asset_id, asset_update, current_user.uid
    )

    if asset_update.symbol or (
        asset.symbol and not (asset.meta_data or {}).get("logo_url")
    ):
        background_tasks.add_task(
            asset_service.AssetService.fetch_and_update_logo, asset.id
        )

    return asset


@router.delete("/{asset_id}")
def delete_asset(
    asset_id: int,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_scope("assets:write"))],
) -> dict[str, str]:
    """Delete an owned asset and its associated transactions."""
    asset_service.AssetService.delete_asset(db, asset_id, current_user.uid)
    return {"message": "Asset and associated transactions deleted"}


@router.get(
    "/{asset_id}/transactions", response_model=list[schemas.TransactionResponse]
)
def read_asset_transactions(
    asset_id: int,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_scope("transactions:read"))],
    limit: Annotated[int, Query(ge=1, le=500)] = 20,
) -> list[models.Transaction]:
    """List recent transactions for an owned asset."""
    return transaction_service.TransactionService.get_by_asset_id(
        db, asset_id, current_user.uid, limit
    )
