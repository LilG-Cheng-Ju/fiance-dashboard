"""Remote Streamable HTTP MCP server (/mcp) and public English AI guide (/llms.txt)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from src.config.settings import Settings, get_settings
from src.database import get_db
from src.dependencies.auth import AuthContext, require_auth_context
from src.mcp import tools as _tools  # noqa: F401
from src.mcp.discovery import discovery_router
from src.mcp.runtime import (
    McpRequestContext,
    dispatch_stateless_mcp,
    mcp_ctx,
    mcp_lifespan,
    mcp_server,
)

router = APIRouter(tags=["mcp"])

AuthDep = Annotated[AuthContext, Depends(require_auth_context)]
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
    token = mcp_ctx.set(
        McpRequestContext(auth_ctx=auth_ctx, db=db, settings=settings)
    )
    try:
        return await dispatch_stateless_mcp(request)
    finally:
        mcp_ctx.reset(token)


router.include_router(discovery_router)

__all__ = [
    "mcp_lifespan",
    "mcp_server",
    "router",
]
