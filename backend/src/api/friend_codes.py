"""Friend invite code redemption and admin management endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from src import database, models, schemas
from src.core.rate_limit import limit_by_ip, limit_by_user
from src.dependencies.auth import require_admin_user, require_human_user
from src.services.friend_code_service import FriendCodeService

router = APIRouter(prefix="/friend-codes", tags=["Friend Codes"])
admin_router = APIRouter(
    prefix="/admin/friend-codes",
    tags=["Admin: Friend Codes"],
    dependencies=[Depends(require_admin_user)],
)


@router.post(
    "/redeem",
    response_model=schemas.UserRead,
    dependencies=[
        Depends(limit_by_ip("friend-code-redeem")),
        Depends(limit_by_user("friend-code-redeem")),
    ],
)
def redeem_friend_code(
    payload: schemas.FriendCodeRedeem,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_human_user)],
) -> models.User:
    """Redeem a friend code to upgrade a USER account to FRIEND."""
    return FriendCodeService.redeem_code(db, current_user, payload.code)


@admin_router.get("", response_model=list[schemas.FriendCodeRead])
def get_all_friend_codes(
    db: Annotated[Session, Depends(database.get_db)],
) -> list[models.FriendCode]:
    """[Admin] Retrieve all generated friend codes."""
    return FriendCodeService.get_all_codes(db)


@admin_router.post(
    "",
    response_model=list[schemas.FriendCodeRead],
    status_code=status.HTTP_201_CREATED,
)
def create_new_friend_codes(
    payload: schemas.FriendCodeCreate,
    db: Annotated[Session, Depends(database.get_db)],
) -> list[models.FriendCode]:
    """[Admin] Generate a new batch of friend codes."""
    return FriendCodeService.create_friend_codes(db, payload.count)