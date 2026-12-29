"""Shared MCP server singleton, request context, session guard, and HTTP dispatch."""

import asyncio
import json
import logging
from collections.abc import AsyncGenerator, AsyncIterator, Callable
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any, Literal

from fastapi import HTTPException, Request, Response
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.types import Icon
from sqlalchemy.orm import Session, sessionmaker
from starlette.types import Message

from mcp import MCPError
from src.config.settings import Settings, get_settings
from src.core.rate_limit import enforce_user_rate_limit
from src.dependencies.auth import AuthContext

logger = logging.getLogger(__name__)

AssetTypeLiteral = Literal[
    "CASH",
    "STOCK",
    "CRYPTO",
    "GOLD",
    "LIABILITY",
    "CREDIT_CARD",
    "PENDING",
]
TransactionTypeLiteral = Literal[
    "INITIAL",
    "DEPOSIT",
    "WITHDRAW",
    "BUY",
    "SELL",
    "DIVIDEND",
    "TRANSFER_OUT",
    "TRANSFER_IN",
    "ADJUSTMENT",
    "INTEREST",
]

_INSUFFICIENT_SCOPE_CODE = -32003


@dataclass(frozen=True)
class McpRequestContext:
    """Per-request dependencies bound to the active stateless MCP invocation."""

    auth_ctx: AuthContext
    user_uid: str
    user_profile: dict[str, Any]
    session_factory: sessionmaker[Session]
    settings: Settings


mcp_ctx: ContextVar[McpRequestContext | None] = ContextVar("mcp_ctx", default=None)


def build_mcp_icons(settings: Settings) -> list[Icon] | None:
    """Build absolute serverInfo.icons URLs on PUBLIC_BASE_URL; omit when unset."""
    api_origin = settings.public_base_url
    if not api_origin:
        return None
    base = api_origin.rstrip("/")
    return [
        Icon(src=f"{base}/icon-192.png", mime_type="image/png", sizes=["192x192"]),
        Icon(
            src=f"{base}/apple-touch-icon.png",
            mime_type="image/png",
            sizes=["180x180"],
        ),
        Icon(src=f"{base}/favicon.svg", mime_type="image/svg+xml", sizes=["any"]),
    ]


_startup_settings = get_settings()

mcp_server = MCPServer(
    "finance-dashboard",
    title="Growpilot",
    version=_startup_settings.app_version,
    website_url=_startup_settings.resolved_frontend_base_url,
    icons=build_mcp_icons(_startup_settings),
    instructions=(
        "Finance Dashboard remote MCP server for personal asset tracking, "
        "portfolio summaries with live market/FX valuation, multi-currency holdings "
        "(CASH, STOCK, CRYPTO, GOLD, LIABILITY, CREDIT_CARD, PENDING), ledger "
        "transactions with moving-average cost basis and funding deductions, and "
        "daily net-worth snapshots."
    ),
)


def configure_mcp_branding(settings: Settings) -> None:
    """Synchronize MCP serverInfo icons and website_url with runtime Settings."""
    mcp_server._lowlevel_server.icons = build_mcp_icons(settings)
    mcp_server._lowlevel_server.website_url = settings.resolved_frontend_base_url


_active_session_manager: StreamableHTTPSessionManager | None = None


@asynccontextmanager
async def mcp_lifespan() -> AsyncGenerator[None, None]:
    """Start and cleanly shut down the shared stateless MCP session manager."""
    global _active_session_manager
    # Create a fresh manager per lifespan because run() is single-use across test apps.
    manager = StreamableHTTPSessionManager(
        app=mcp_server._lowlevel_server,
        json_response=True,
        stateless=True,
    )
    async with manager.run():
        _active_session_manager = manager
        try:
            yield
        finally:
            _active_session_manager = None


def json_text(payload: Any) -> str:
    """Serialize a tool result dictionary or list into formatted UTF-8 JSON."""
    return json.dumps(payload, ensure_ascii=False, indent=2, default=str)


def dump_model(schema_cls: Any, obj: Any) -> dict[str, Any]:
    """Validate an ORM entity via a Pydantic schema and dump JSON-safe dict."""
    result: dict[str, Any] = schema_cls.model_validate(obj).model_dump(mode="json")
    return result


async def run_in_tool_db[T](
    ctx: McpRequestContext,
    fn: Callable[[Session], T],
) -> T:
    """Execute a synchronous DB callback with a thread-local Session and rollback."""

    def _execute() -> T:
        with ctx.session_factory() as thread_db:
            try:
                return fn(thread_db)
            except Exception:
                thread_db.rollback()
                raise

    return await asyncio.to_thread(_execute)


@asynccontextmanager
async def tool_session(
    scope: str,
    *,
    rate_limit_bucket: str | None = None,
) -> AsyncIterator[McpRequestContext]:
    """Enforce PAT scope, optional rate limits, and clean MCP error mapping."""
    ctx = mcp_ctx.get()
    if ctx is None:
        raise ToolError("MCP request context unavailable.")
    if not ctx.auth_ctx.has_scope(scope):
        raise MCPError(
            code=_INSUFFICIENT_SCOPE_CODE,
            message=f"Missing required scope: {scope}",
        )
    try:
        if rate_limit_bucket is not None:
            enforce_user_rate_limit(
                rate_limit_bucket,
                ctx.user_uid,
                ctx.settings,
            )
        yield ctx
    except MCPError:
        raise
    except HTTPException as exc:
        raise ToolError(str(exc.detail)) from exc
    except ValueError as exc:
        raise ToolError(str(exc)) from exc
    except Exception as exc:
        logger.exception("Unhandled MCP tool error (%s)", type(exc).__name__)
        raise ToolError("Unexpected server error while executing tool.") from exc


async def dispatch_stateless_mcp(request: Request) -> Response:
    """Forward an ASGI HTTP request to the stateless Streamable HTTP MCP manager."""
    status_code = 200
    response_headers: dict[str, str] = {}
    body_chunks: list[bytes] = []

    async def capture_send(message: Message) -> None:
        nonlocal status_code
        msg_type = message["type"]
        if msg_type == "http.response.start":
            status_code = int(message["status"])
            for raw_name, raw_val in message.get("headers", []):
                name = raw_name.decode("latin-1")
                if name.lower() != "content-length":
                    response_headers[name] = raw_val.decode("latin-1")
        elif msg_type == "http.response.body":
            body_chunks.append(bytes(message.get("body", b"")))

    if _active_session_manager is not None:
        await _active_session_manager.handle_request(
            request.scope, request.receive, capture_send
        )
    else:
        # Support tests that invoke TestClient without entering FastAPI lifespan.
        ephemeral_manager = StreamableHTTPSessionManager(
            app=mcp_server._lowlevel_server,
            json_response=True,
            stateless=True,
        )
        async with ephemeral_manager.run():
            await ephemeral_manager.handle_request(
                request.scope, request.receive, capture_send
            )

    return Response(
        content=b"".join(body_chunks),
        status_code=status_code,
        headers=response_headers,
    )
