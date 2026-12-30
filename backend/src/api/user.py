"""User profile and RBAC administration endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from src import database, models, schemas
from src.dependencies.auth import (
    get_current_user,
    require_admin_user,
    require_human_user,
    require_owner_user,
)
from src.services import user_service

router = APIRouter(prefix="/users", tags=["Users"])


@router.get("/me", response_model=schemas.UserRead)
def read_users_me(
    current_user: Annotated[models.User, Depends(get_current_user)],
) -> models.User:
    """Return the currently authenticated user's profile."""
    return current_user


@router.get("", response_model=list[schemas.UserRead])
def read_users(
    db: Annotated[Session, Depends(database.get_db)],
    _: Annotated[models.User, Depends(require_admin_user)],
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 20,
    q: Annotated[str | None, Query(description="Search by email")] = None,
    role: Annotated[
        models.UserRole | None, Query(description="Filter by user role")
    ] = None,
    sort_by: Annotated[
        str,
        Query(
            description="Field to sort by (created_at, last_login_at, email, role)",
        ),
    ] = "created_at",
    order: Annotated[
        str,
        Query(pattern="^(asc|desc)$", description="Sort order (asc or desc)"),
    ] = "desc",
) -> list[models.User]:
    """[Admin Only] List users with pagination, search, filtering, and sorting."""
    return user_service.UserService.get_users(
        db,
        skip=skip,
        limit=limit,
        email_query=q,
        role=role,
        sort_by=sort_by,
        descending=(order == "desc"),
    )


@router.patch("/{uid}/role", response_model=schemas.UserRead)
def update_user_role(
    uid: str,
    role_update: schemas.UserRoleUpdate,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_admin_user)],
) -> models.User:
    """[Admin/Owner] Update a target user's role with privilege escalation guards."""
    if uid == current_user.uid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot change your own role",
        )

    privileged_roles = {models.UserRole.OWNER, models.UserRole.ADMIN}
    if (
        role_update.role in privileged_roles
        and current_user.role != models.UserRole.OWNER
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only OWNER can assign ADMIN or OWNER roles",
        )

    target_user = user_service.UserService.get_user(db, uid)
    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    if (
        target_user.role in privileged_roles
        and current_user.role != models.UserRole.OWNER
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only OWNER can modify ADMIN or OWNER users",
        )

    updated_user = user_service.UserService.update_user(
        db, uid, {"role": role_update.role}
    )
    if not updated_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )
    return updated_user


@router.patch("/{uid}/status", response_model=schemas.UserRead)
def update_user_status(
    uid: str,
    status_update: schemas.UserStatusUpdate,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_admin_user)],
) -> models.User:
    """[Admin/Owner] Activate or deactivate a target user account."""
    if uid == current_user.uid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot change your own active status",
        )

    target_user = user_service.UserService.get_user(db, uid)
    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    privileged_roles = {models.UserRole.OWNER, models.UserRole.ADMIN}
    if (
        target_user.role in privileged_roles
        and current_user.role != models.UserRole.OWNER
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only OWNER can modify ADMIN or OWNER users",
        )

    updated_user = user_service.UserService.update_user(
        db, uid, {"is_active": status_update.is_active}
    )
    if not updated_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )
    return updated_user


@router.post("/me/mark-prompt-seen", response_model=schemas.UserRead)
def mark_prompt_as_seen(
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_human_user)],
) -> models.User:
    """Mark that the current human user has seen the friend code prompt."""
    return user_service.UserService.mark_prompt_seen(db, current_user)


@router.delete("/{uid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    uid: str,
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_owner_user)],
) -> None:
    """[Owner Only] Delete a user and all associated data."""
    if uid == current_user.uid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete yourself",
        )

    success = user_service.UserService.delete_user(db, uid)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )
