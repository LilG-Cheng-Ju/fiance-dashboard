"""Personal API Token lifecycle service."""

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from src import models, schemas
from src.core.time import utcnow
from src.dependencies.auth import generate_personal_token

MAX_ACTIVE_TOKENS_PER_USER = 20


class TokenService:
    """Service methods for listing, minting, and revoking Personal API Tokens."""

    @staticmethod
    def list_active_tokens(db: Session, user_id: str) -> list[models.ApiToken]:
        """List non-revoked Personal API Tokens owned by a user (including expired)."""
        return list(
            db.scalars(
                select(models.ApiToken)
                .where(
                    models.ApiToken.user_id == user_id,
                    models.ApiToken.revoked_at.is_(None),
                )
                .order_by(models.ApiToken.created_at.desc())
            ).all()
        )

    @staticmethod
    def create_token(
        db: Session,
        user_id: str,
        payload: schemas.ApiTokenCreate,
    ) -> schemas.ApiTokenCreatedResponse:
        """Mint a new Personal API Token for a user."""
        now = utcnow()
        active_count = (
            db.scalar(
                select(func.count())
                .select_from(models.ApiToken)
                .where(
                    models.ApiToken.user_id == user_id,
                    models.ApiToken.revoked_at.is_(None),
                    or_(
                        models.ApiToken.expires_at.is_(None),
                        models.ApiToken.expires_at > now,
                    ),
                )
            )
            or 0
        )
        if active_count >= MAX_ACTIVE_TOKENS_PER_USER:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Maximum of {MAX_ACTIVE_TOKENS_PER_USER} active API tokens "
                    "reached. Revoke an existing token before creating a new one."
                ),
            )

        plaintext, prefix, token_hash = generate_personal_token()
        token = models.ApiToken(
            user_id=user_id,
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

    @staticmethod
    def revoke_token(db: Session, user_id: str, token_id: str) -> None:
        """Soft-revoke an active Personal API Token owned by a user."""
        token = db.scalar(
            select(models.ApiToken).where(
                models.ApiToken.id == token_id,
                models.ApiToken.user_id == user_id,
                models.ApiToken.revoked_at.is_(None),
            )
        )
        if token is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Token not found",
            )

        token.revoked_at = utcnow()
        db.commit()
