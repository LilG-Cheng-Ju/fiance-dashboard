"""FastAPI application entrypoint and security middleware configuration."""

import logging
import re
import uuid
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from src import database
from src import mcp as mcp_router
from src.api import (
    assets,
    friend_codes,
    market,
    snapshots,
    tokens,
    transactions,
    user,
)
from src.config.settings import Settings, get_settings
from src.core.logging import configure_logging, request_id_ctx

logger = logging.getLogger(__name__)
_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    async with mcp_router.mcp_lifespan():
        yield


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Build and configure the FastAPI application instance."""
    settings = settings_override or get_settings()
    configure_logging(settings.is_dev)

    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        openapi_url="/openapi.json" if settings.is_dev else None,
        docs_url="/docs" if settings.is_dev else None,
        redoc_url="/redoc" if settings.is_dev else None,
        lifespan=_lifespan,
    )

    if settings_override is not None:
        application.dependency_overrides[get_settings] = lambda: settings_override

    @application.middleware("http")
    async def attach_request_id_and_security_headers(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        incoming = request.headers.get("X-Request-ID", "").strip()
        req_id = (
            incoming if _REQUEST_ID_RE.fullmatch(incoming) else uuid.uuid4().hex[:16]
        )
        token = request_id_ctx.set(req_id)
        try:
            try:
                response = await call_next(request)
            except Exception as exc:
                logger.exception("Unhandled exception: %s", type(exc).__name__)
                response = JSONResponse(
                    status_code=500,
                    content={
                        "detail": "Internal server error",
                        "request_id": req_id,
                    },
                )
            path = request.url.path
            is_dev_docs = settings.is_dev and (
                path in {"/docs", "/redoc", "/openapi.json"}
                or path.startswith("/docs/")
                or path.startswith("/redoc/")
            )
            response.headers["X-Request-ID"] = req_id
            response.headers["X-Content-Type-Options"] = "nosniff"
            response.headers["X-Frame-Options"] = "DENY"
            response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
            response.headers["Permissions-Policy"] = (
                "geolocation=(), microphone=(), camera=()"
            )
            response.headers["Content-Security-Policy"] = (
                "frame-ancestors 'none'"
                if is_dev_docs
                else "default-src 'none'; frame-ancestors 'none'"
            )
            if (
                path == "/api"
                or path.startswith("/api/")
                or path == "/mcp"
                or path.startswith("/mcp/")
            ):
                response.headers["Cache-Control"] = "no-store"
            return response
        finally:
            request_id_ctx.reset(token)

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "Accept",
            "X-Request-ID",
            "X-Cron-Secret",
            "Mcp-Session-Id",
            "Mcp-Protocol-Version",
        ],
        expose_headers=["Mcp-Session-Id", "Mcp-Protocol-Version"],
    )

    application.include_router(assets.router, prefix="/api")
    application.include_router(transactions.router, prefix="/api")
    application.include_router(snapshots.router, prefix="/api")
    application.include_router(market.router, prefix="/api")
    application.include_router(user.router, prefix="/api")
    application.include_router(tokens.router, prefix="/api")
    application.include_router(friend_codes.router, prefix="/api")
    application.include_router(friend_codes.admin_router, prefix="/api")
    application.include_router(mcp_router.router)

    @application.get("/")
    def root() -> dict[str, str]:
        """Root status message for backward-compatible liveness checks."""
        return {"message": "Growpilot API is running!"}

    @application.get("/healthz", tags=["system"])
    def healthz(
        runtime_settings: Annotated[Settings, Depends(get_settings)],
    ) -> dict[str, str]:
        """Return service health metadata without exposing PROD environment details."""
        payload = {
            "status": "ok",
            "service": "finance-dashboard-api",
        }
        if runtime_settings.is_dev:
            payload["env"] = runtime_settings.app_env
        return payload

    @application.get("/readyz", tags=["system"])
    def readyz(
        db: Annotated[Session, Depends(database.get_db)],
    ) -> dict[str, str]:
        """Verify database connectivity for readiness probes."""
        try:
            db.execute(text("SELECT 1"))
        except Exception as exc:
            logger.error("Readiness probe failed: %s", type(exc).__name__)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database unavailable",
            ) from exc
        return {"status": "ready"}

    return application


app = create_app()