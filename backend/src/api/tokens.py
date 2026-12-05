"""Personal API Token management endpoints for Remote MCP and REST automation."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from src import database, models, schemas
from src.core.rate_limit import limit_by_user
from src.dependencies.auth import (
    generate_personal_token,
    require_human_user,
    utcnow_naive,
)

router = APIRouter(prefix="/tokens", tags=["API Tokens"])

MAX_ACTIVE_TOKENS_PER_USER = 20


@router.get("", response_model=list[schemas.ApiTokenResponse])
def list_tokens(
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_human_user)],
) -> list[models.ApiToken]:
    """List active (non-revoked) Personal API Tokens owned by the caller."""
    return (
        db.query(models.ApiToken)
        .filter(
            models.ApiToken.user_id == current_user.uid,
            models.ApiToken.revoked_at.is_(None),
        )
        .order_by(models.ApiToken.created_at.desc())
        .all()
    )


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
    active_count = (
        db.query(models.ApiToken)
        .filter(
            models.ApiToken.user_id == current_user.uid,
            models.ApiToken.revoked_at.is_(None),
        )
        .count()
    )
    if active_count >= MAX_ACTIVE_TOKENS_PER_USER:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Maximum of {MAX_ACTIVE_TOKENS_PER_USER} active API tokens reached. "
                "Revoke an existing token before creating a new one."
            ),
        )

    plaintext, prefix, token_hash = generate_personal_token()
    token = models.ApiToken(
        user_id=current_user.uid,
        name=payload.name,
        token_prefix=prefix,
        token_hash=token_hash,
        scopes=payload.scopes,
        expires_at=payload.expires_at,
    )
    db.add(token)
    db.commit()
    db.refresh(token)

    return schemas.ApiTokenCreatedResponse(
        **schemas.ApiTokenResponse.model_validate(token).model_dump(),
        plaintext_token=plaintext,
    )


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
    token = (
        db.query(models.ApiToken)
        .filter(
            models.ApiToken.id == token_id,
            models.ApiToken.user_id == current_user.uid,
            models.ApiToken.revoked_at.is_(None),
        )
        .first()
    )
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Token not found",
        )

    token.revoked_at = utcnow_naive()
    db.commit()
