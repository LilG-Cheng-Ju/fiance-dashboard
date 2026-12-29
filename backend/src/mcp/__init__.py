"""Remote Streamable HTTP MCP server (/mcp) and public English AI guide (/llms.txt)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session, sessionmaker

from src import schemas
from src.config.settings import Settings, get_settings
from src.database import get_db
from src.dependencies.auth import AuthContext, require_mcp_auth_context
from src.mcp import tools as _tools  # noqa: F401
from src.mcp.discovery import discovery_router
from src.mcp.runtime import (
    McpRequestContext,
    configure_mcp_branding,
    dispatch_stateless_mcp,
    dump_model,
    mcp_ctx,
    mcp_lifespan,
    mcp_server,
)

router = APIRouter(tags=["mcp"])

AuthDep = Annotated[AuthContext, Depends(require_mcp_auth_context)]
DbSession = Annotated[Session, Depends(get_db)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


@router.post("/mcp")
async def mcp_endpoint(
    request: Request,
    auth_ctx: AuthDep,
    db: DbSession,
    settings: SettingsDep,
) -> Response:
    """Stateless Streamable HTTP MCP transport backed by the official MCP SDK."""
    # Bind a sessionmaker rather than sharing the request-thread sync Session
    # across asyncio.to_thread() worker executions.
    bind = db.get_bind()
    user_uid = auth_ctx.user.uid
    user_profile = dump_model(schemas.UserRead, auth_ctx.user)
    session_factory = sessionmaker(
        autocommit=False,
        autoflush=False,
        bind=bind,
    )
    token = mcp_ctx.set(
        McpRequestContext(
            auth_ctx=auth_ctx,
            user_uid=user_uid,
            user_profile=user_profile,
            session_factory=session_factory,
            settings=settings,
        )
    )
    try:
        # Release the auth-phase Session/connection before slow upstream market
        # calls or thread-local tool DB queries check out a pool connection.
        db.close()
        return await dispatch_stateless_mcp(request)
    finally:
        mcp_ctx.reset(token)


router.include_router(discovery_router)

__all__ = [
    "configure_mcp_branding",
    "mcp_lifespan",
    "mcp_server",
    "router",
]
