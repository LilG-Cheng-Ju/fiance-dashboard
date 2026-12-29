"""FastAPI application entrypoint and security middleware configuration."""

from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi_core.oauth import PublicOAuthCorsMiddleware
from fastapi_core.observability.health import create_health_router
from fastapi_core.security.headers import install_edge_middleware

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
from src.core.logging import configure_logging
from src.core.oauth_wiring import build_oauth_routers

_CORS_ALLOW_METHODS = ["GET", "POST", "PATCH", "DELETE", "OPTIONS"]
_CORS_ALLOW_HEADERS = [
    "Authorization",
    "Content-Type",
    "Accept",
    "X-Request-ID",
    "X-Cron-Secret",
    "Mcp-Session-Id",
    "Mcp-Protocol-Version",
]
_CORS_EXPOSE_HEADERS = [
    "X-Request-ID",
    "Retry-After",
    "Mcp-Session-Id",
    "Mcp-Protocol-Version",
    "WWW-Authenticate",
]


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    async with mcp_router.mcp_lifespan():
        yield


def _get_health_dev_env(
    runtime_settings: Annotated[Settings, Depends(get_settings)],
) -> str | None:
    """Expose APP_ENV in /healthz solely when running in DEV mode."""
    return runtime_settings.app_env if runtime_settings.is_dev else None


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Build and configure the FastAPI application instance."""
    settings = settings_override or get_settings()
    configure_logging(settings.is_dev)
    mcp_router.configure_mcp_branding(settings)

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

    install_edge_middleware(
        application,
        is_dev=settings.is_dev,
        no_store_prefixes=("/api", "/mcp", "/oauth/"),
        pragma_no_cache_prefixes=("/oauth/",),
        relaxed_csp_paths=(
            "/docs",
            "/redoc",
            "/openapi.json",
            "/docs/oauth2-redirect",
            "/redoc/assets",
        ),
        permissions_policy="geolocation=(), microphone=(), camera=()",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=_CORS_ALLOW_METHODS,
        allow_headers=_CORS_ALLOW_HEADERS,
        expose_headers=_CORS_EXPOSE_HEADERS,
    )

    oauth_routers = build_oauth_routers()
    # Registered last so it runs outermost for public OAuth/MCP paths only.
    application.add_middleware(
        PublicOAuthCorsMiddleware,
        allowed_paths=oauth_routers.public_cors_paths,
    )

    application.include_router(assets.router, prefix="/api")
    application.include_router(transactions.router, prefix="/api")
    application.include_router(snapshots.router, prefix="/api")
    application.include_router(market.router, prefix="/api")
    application.include_router(user.router, prefix="/api")
    application.include_router(tokens.router, prefix="/api")
    application.include_router(friend_codes.router, prefix="/api")
    application.include_router(friend_codes.admin_router, prefix="/api")
    application.include_router(oauth_routers.api_router, prefix="/api")
    application.include_router(oauth_routers.admin_router, prefix="/api")
    application.include_router(oauth_routers.public_router)
    application.include_router(mcp_router.router)

    application.include_router(
        create_health_router(
            service_name="finance-dashboard-api",
            get_db=database.get_db,
            get_dev_env=_get_health_dev_env,
        )
    )

    @application.get("/")
    def root() -> dict[str, str]:
        """Root status message for backward-compatible liveness checks."""
        return {"message": "Growpilot API is running!"}

    brand_icons_dir = Path(__file__).resolve().parent / "src" / "static" / "brand"
    icon_routes: tuple[tuple[str, str, str], ...] = (
        ("/favicon.ico", "favicon.ico", "image/x-icon"),
        ("/favicon.svg", "favicon.svg", "image/svg+xml"),
        ("/apple-touch-icon.png", "apple-touch-icon.png", "image/png"),
        ("/icon-192.png", "icon-192.png", "image/png"),
    )
    for route_path, filename, media_type in icon_routes:
        file_path = brand_icons_dir / filename

        def _make_icon_handler(
            target: Path = file_path, mime: str = media_type
        ) -> Callable[[], Awaitable[FileResponse]]:
            async def _serve_icon() -> FileResponse:
                return FileResponse(
                    target,
                    media_type=mime,
                    headers={"Cache-Control": "public, max-age=86400"},
                )

            return _serve_icon

        application.add_api_route(
            route_path,
            _make_icon_handler(),
            methods=["GET"],
            include_in_schema=False,
        )

    return application


app = create_app()