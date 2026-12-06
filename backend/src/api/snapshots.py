"""Daily net-worth snapshot trigger (cron) and trend query endpoints."""

import secrets
from datetime import date, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy.orm import Session

from src import database, models, schemas
from src.config.settings import Settings, get_settings
from src.core.time import app_today
from src.dependencies.auth import require_scope
from src.services.snapshot_service import SnapshotService

router = APIRouter(prefix="/snapshots", tags=["Snapshots"])


@router.post("/capture-all", summary="Trigger daily snapshot for all users")
def trigger_daily_snapshot(
    db: Annotated[Session, Depends(database.get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    target_date: Annotated[
        date | None,
        Query(
            description=(
                "Force snapshot for specific date (YYYY-MM-DD). Defaults to yesterday."
            )
        ),
    ] = None,
    x_cron_secret: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    """Triggered by Cloud Scheduler to generate daily snapshots for all users."""
    if settings.cron_secret is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Cron secret is not configured",
        )

    expected_secret = settings.cron_secret.get_secret_value()
    if not x_cron_secret or not secrets.compare_digest(
        x_cron_secret.encode("utf-8"),
        expected_secret.encode("utf-8"),
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid Cron Secret",
        )

    snapshot_date = target_date or (app_today() - timedelta(days=1))
    summary = SnapshotService.capture_all_users_snapshots(db, snapshot_date)
    return {
        "message": "Daily snapshot capture completed",
        **summary,
    }


@router.get(
    "",
    response_model=list[schemas.AssetSnapshotResponse],
    summary="Get historical snapshots for trend chart",
)
def get_snapshots(
    db: Annotated[Session, Depends(database.get_db)],
    current_user: Annotated[models.User, Depends(require_scope("snapshots:read"))],
    start_date: Annotated[
        date | None, Query(description="Start date in YYYY-MM-DD format")
    ] = None,
    end_date: Annotated[
        date | None, Query(description="End date in YYYY-MM-DD format")
    ] = None,
) -> list[models.AssetSnapshot]:
    """Fetch historical asset snapshots for the authenticated user."""
    resolved_end = end_date or app_today()
    resolved_start = start_date or (resolved_end - timedelta(days=365))

    return SnapshotService.list_snapshots(
        db,
        current_user.uid,
        resolved_start,
        resolved_end,
    )
