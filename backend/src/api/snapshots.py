"""Daily net-worth snapshot trigger (cron) and trend query endpoints."""

import logging
import secrets
from datetime import date, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy.orm import Session

from src import database, models, schemas
from src.config.settings import Settings, get_settings
from src.dependencies.auth import require_scope
from src.services.snapshot_service import SnapshotService

logger = logging.getLogger(__name__)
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

    users = db.query(models.User).all()
    results: list[dict[str, Any]] = []
    snapshot_date = target_date or (date.today() - timedelta(days=1))

    logger.info("Starting daily snapshot batch for %d users", len(users))

    for user in users:
        try:
            net_worth = SnapshotService.create_daily_snapshot(
                db, user.uid, snapshot_date
            )
            results.append(
                {"uid": user.uid, "status": "success", "net_worth": net_worth}
            )
        except Exception:
            db.rollback()
            logger.exception("Failed snapshot for user %s", user.uid)
            results.append(
                {
                    "uid": user.uid,
                    "status": "failed",
                    "error": "Snapshot generation failed",
                }
            )

    logger.info("Daily snapshot batch completed")
    return {"message": "Batch snapshot completed", "details": results}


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
    resolved_end = end_date or date.today()
    resolved_start = start_date or (resolved_end - timedelta(days=365))

    return (
        db.query(models.AssetSnapshot)
        .filter(
            models.AssetSnapshot.user_id == current_user.uid,
            models.AssetSnapshot.snapshot_date >= resolved_start,
            models.AssetSnapshot.snapshot_date <= resolved_end,
        )
        .order_by(models.AssetSnapshot.snapshot_date.asc())
        .all()
    )
