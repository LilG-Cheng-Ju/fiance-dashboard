"""Personal API Token management endpoints for Remote MCP and REST automation."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from src import database, models, schemas
from src.core.rate_limit import limit_by_user
from src.dependencies.auth import require_human_user
from src.services.token_service import MAX_ACTIVE_TOKENS_PER_USER, TokenService

router = APIRouter(prefix="/tokens", tags=["API Tokens"])

__all__ = ["MAX_ACTIVE_TOKENS_PER_USER", "router"]


@router.get("", response_model=list[schemas.ApiTokenResponse])
def list_tokens(
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_human_user)],
) -> list[models.ApiToken]:
    """List active (non-revoked) Personal API Tokens owned by the caller."""
    return TokenService.list_active_tokens(db, current_user.uid)


@router.post(
    "",
    response_model=schemas.ApiTokenCreatedResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(limit_by_user("auth_actions"))],
)
def create_token(
    payload: schemas.ApiTokenCreate,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_human_user)],
) -> schemas.ApiTokenCreatedResponse:
    """Mint a new Personal API Token (interactive human sessions only)."""
    return TokenService.create_token(db, current_user.uid, payload)


@router.delete(
    "/{token_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(limit_by_user("auth_actions"))],
)
def revoke_token(
    token_id: str,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_human_user)],
) -> None:
    """Soft-revoke an active Personal API Token owned by the caller."""
    TokenService.revoke_token(db, current_user.uid, token_id)
