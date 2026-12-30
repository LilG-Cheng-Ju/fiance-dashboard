"""Public discovery endpoints (/gpt-openapi.json and /llms.txt) for AI clients."""
# ruff: noqa: E501

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse, PlainTextResponse

from src.config.settings import Settings, get_settings, resolve_public_origin
from src.core.rate_limit import limit_by_ip

discovery_router = APIRouter(tags=["mcp"])
SettingsDep = Annotated[Settings, Depends(get_settings)]

_EXCLUDED_GPT_OPENAPI_PREFIXES: tuple[str, ...] = (
    "/api/tokens",
    "/api/admin",
    "/api/oauth",
    "/api/friend-codes",
    "/api/snapshots/capture-all",
    "/api/users/me/mark-prompt-seen",
)
_HTTP_METHODS = frozenset({"get", "post", "patch", "put", "delete"})
_SCHEMA_REF_PREFIX = "#/components/schemas/"


def _resolve_public_origin(request: Request, settings: Settings | None = None) -> str:
    return resolve_public_origin(
        str(request.base_url),
        request.headers.get("x-forwarded-proto"),
        public_base_url=settings.public_base_url if settings is not None else None,
    )


def _collect_schema_refs(node: Any, refs: set[str]) -> None:
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str) and ref.startswith(_SCHEMA_REF_PREFIX):
            refs.add(ref[len(_SCHEMA_REF_PREFIX) :])
        for value in node.values():
            _collect_schema_refs(value, refs)
    elif isinstance(node, list):
        for item in node:
            _collect_schema_refs(item, refs)


def _is_gpt_openapi_path_allowed(path: str) -> bool:
    if not path.startswith("/api/"):
        return False
    if path.startswith(_EXCLUDED_GPT_OPENAPI_PREFIXES):
        return False
    return not (
        path == "/api/users"
        or (path.startswith("/api/users/") and path != "/api/users/me")
    )


@discovery_router.get(
    "/gpt-openapi.json",
    response_class=JSONResponse,
    include_in_schema=False,
    dependencies=[Depends(limit_by_ip("market"))],
)
async def gpt_openapi_schema(
    request: Request,
    settings: SettingsDep,
) -> JSONResponse:
    """Public curated OpenAPI spec for ChatGPT Custom GPT Actions (<= 30 operations)."""
    schema: dict[str, Any] = get_openapi(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "Personal multi-currency asset, liability, ledger transaction, "
            "market quote, and net-worth snapshot API."
        ),
        routes=request.app.routes,
    )
    schema["servers"] = [{"url": _resolve_public_origin(request, settings)}]

    raw_paths = schema.get("paths")
    filtered_paths: dict[str, Any] = {}
    used_ids: set[str] = set()
    if isinstance(raw_paths, dict):
        for path, path_item in raw_paths.items():
            if not _is_gpt_openapi_path_allowed(path):
                continue
            if not isinstance(path_item, dict):
                continue
            cleaned_item: dict[str, Any] = {}
            for key, value in path_item.items():
                lowered = str(key).lower()
                if lowered not in _HTTP_METHODS or not isinstance(value, dict):
                    cleaned_item[key] = value
                    continue
                op = dict(value)
                raw_op_id = str(op.get("operationId", "operation"))
                candidate = (raw_op_id.split("_api_", 1)[0] or raw_op_id)[:64]
                unique_id = candidate
                suffix = 2
                while unique_id in used_ids:
                    tag = f"_{suffix}"
                    unique_id = f"{candidate[: 64 - len(tag)]}{tag}"
                    suffix += 1
                used_ids.add(unique_id)
                op["operationId"] = unique_id
                op["security"] = [{"HTTPBearer": []}]
                cleaned_item[key] = op
            filtered_paths[path] = cleaned_item

    schema["paths"] = filtered_paths
    schema["security"] = [{"HTTPBearer": []}]

    components = schema.setdefault("components", {})
    if isinstance(components, dict):
        components["securitySchemes"] = {
            "HTTPBearer": {
                "type": "http",
                "scheme": "bearer",
                "description": (
                    "Growpilot OAuth 2.1 access token (fd_oat_...) "
                    "or Personal API Token (fd_pat_...)"
                ),
            }
        }
        all_schemas = components.get("schemas")
        if isinstance(all_schemas, dict):
            # Prune unreferenced schemas so excluded admin/oauth/token models never leak.
            needed: set[str] = set()
            frontier: set[str] = set()
            _collect_schema_refs(filtered_paths, frontier)
            while frontier:
                name = frontier.pop()
                if name in needed:
                    continue
                needed.add(name)
                target = all_schemas.get(name)
                if target is not None:
                    _collect_schema_refs(target, frontier)
            components["schemas"] = {
                k: v for k, v in all_schemas.items() if k in needed
            }

    return JSONResponse(content=schema)


@discovery_router.get(
    "/llms.txt",
    response_class=PlainTextResponse,
    dependencies=[Depends(limit_by_ip("market"))],
)
async def llms_txt(request: Request, settings: SettingsDep) -> str:
    """Public English guide enabling AI assistants to integrate with Growpilot."""
    base = _resolve_public_origin(request, settings)
    return f"""# Growpilot (Finance Dashboard) — AI Assistant Integration Guide

Growpilot is a multi-currency personal asset, liability, transaction ledger, and net-worth tracking platform.

## 1. Authentication (OAuth 2.1 Recommended, or Personal API Token)
### Option 1A — OAuth 2.1 Auto-Connect (Recommended for Remote MCP Clients)
Growpilot implements RFC 9728 Protected Resource Metadata, RFC 8414 Authorization Server Metadata, RFC 7591 Dynamic Client Registration (DCR), and OAuth 2.1 with mandatory PKCE (`S256`) and rotating refresh tokens:
- Protected Resource Metadata: `GET {base}/.well-known/oauth-protected-resource/mcp`
- Authorization Server Metadata: `GET {base}/.well-known/oauth-authorization-server`
- Dynamic Client Registration: `POST {base}/oauth/register`
- Authorization Endpoint: `GET {base}/oauth/authorize`
- Token Endpoint: `POST {base}/oauth/token` (issues `fd_oat_...` access tokens and `fd_ort_...` rotating refresh tokens)
- Token Revocation: `POST {base}/oauth/revoke`

Calling `POST {base}/mcp` without credentials returns `401` with `WWW-Authenticate: Bearer resource_metadata="{base}/.well-known/oauth-protected-resource/mcp"`.
Refresh tokens (`fd_ort_...`) cannot be used as Bearer access tokens.

### Option 1B — Personal API Token (`fd_pat_...`) Fallback
For CLI scripts or clients without OAuth support, ask the user for a Personal API Token (`fd_pat_...`), created in Growpilot -> Settings -> AI 助理與 API 存取.
Send either token on every request as:
`Authorization: Bearer <fd_oat_... or fd_pat_...>`

Available permission scopes:
- `assets:read` — read portfolio summary, asset holdings, market quotes/FX, and profile
- `assets:write` — create/update/delete assets and capture daily snapshots
- `transactions:read` — read transaction history for an asset
- `transactions:write` — record or roll back transactions
- `snapshots:read` — read historical daily net-worth snapshots

Note: Both OAuth access tokens (`fd_oat_...`) and Personal API Tokens (`fd_pat_...`) are blocked (`403`) on interactive human or admin routes (`/api/tokens`, `/api/oauth/*`, `/api/admin/*`, `/api/users/*/role`, `/api/users/*/status`, `/api/users/me/mark-prompt-seen`, `/api/friend-codes/*`).

## 2. Option A — Remote MCP (Recommended)
Endpoint: `POST {base}/mcp` (Official Stateless Streamable HTTP / JSON-RPC 2.0)
Required Headers:
- `Authorization: Bearer <TOKEN>`
- `Content-Type: application/json`
- `Accept: application/json, text/event-stream`

Available MCP tools (13 total):
1. `get_portfolio_summary(base_currency="TWD", include_live_prices=True)` [`assets:read`] — Aggregate active holdings into `total_net_worth` (only `include_in_net_worth=True`), `breakdown_by_type`, `asset_count`, and per-asset valuations (falls back to `average_cost` if live quotes fail, and fails closed if FX rates are unavailable).
2. `list_assets(asset_type=None, include_archived=False)` [`assets:read`] — List owned assets, optionally filtered by `asset_type` and archived visibility.
3. `create_asset(name, asset_type, currency="TWD", symbol=None, initial_quantity=0.0, initial_total_cost=0.0, include_in_net_worth=True, region=None, note=None, source_asset_id=None, source_amount=None, exchange_rate=None)` [`assets:write`] — Create an asset and optional genesis transaction (`INITIAL`) + funding deduction (`TRANSFER_OUT`).
4. `update_asset(asset_id, name=None, symbol=None, include_in_net_worth=None, region=None, note=None)` [`assets:write`] — Partially update editable fields or `meta_data` (`region`, `note`) on an owned asset.
5. `delete_asset(asset_id)` [`assets:write`] — Permanently delete an owned asset and roll back linked funding transfers.
6. `list_snapshots(start_date=None, end_date=None, limit=90)` [`snapshots:read`] — Fetch daily net-worth snapshots.
7. `capture_snapshot(snapshot_date=None)` [`assets:write`] — Compute and upsert the daily snapshot for the user.
8. `list_asset_transactions(asset_id, limit=50)` [`transactions:read`] — List recent ledger transactions for an owned asset.
9. `add_transaction(asset_id, transaction_type, amount, quantity_change=0.0, price_at_transaction=None, exchange_rate=None, source_asset_id=None, source_amount=None, source_currency=None, note=None, transaction_date=None)` [`transactions:write`] — Record a ledger transaction and update moving-average cost basis / linked funding account.
10. `delete_transaction(transaction_id)` [`transactions:write`] — Delete an owned transaction and roll back its balance/cost-basis impact and linked transfers.
11. `get_stock_price(ticker, region="US")` [`assets:read`] — Fetch live market price and currency for a ticker (`US`, `TW`, `JP`).
12. `get_exchange_rate(from_currency, to_currency="TWD")` [`assets:read`] — Fetch live FX cross-rate between supported currencies.
13. `get_user_profile()` [`assets:read`] — Inspect the authenticated user's profile (`uid`, `email`, `role`, `is_active`, `created_at`).

## 3. Option B — ChatGPT Custom GPT Actions / REST API (OpenAPI)
Base URL: `{base}/api`
OpenAPI Schema (ChatGPT Custom GPT Actions / REST): `{base}/gpt-openapi.json`

Key endpoints:
- `GET /api/assets/` [`assets:read`] — list assets
- `POST /api/assets/` [`assets:write`] — create asset
- `PATCH /api/assets/{{asset_id}}` [`assets:write`] — update asset
- `DELETE /api/assets/{{asset_id}}` [`assets:write`] — delete asset
- `GET /api/assets/{{asset_id}}/transactions?limit=20` [`transactions:read`] — list asset transactions
- `POST /api/transactions` [`transactions:write`] — record transaction
- `DELETE /api/transactions/{{transaction_id}}` [`transactions:write`] — roll back and delete transaction
- `GET /api/snapshots?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD` [`snapshots:read`] — list snapshots
- `GET /api/market/stock/{{ticker}}?region=US|TW|JP` — live market quote
- `GET /api/market/rate?from_curr=USD&to_curr=TWD` — live FX rate
- `GET /api/users/me` — authenticated user profile

## 4. Accounting & Sign Conventions
- Market `BUY`: `amount` is negative (total native cost, e.g. `-600.0`), `quantity_change` is positive (`+10.0`).
- Market `SELL`: `amount` is positive (total native proceeds, e.g. `600.0`), `quantity_change` is negative (`-4.0`).
- `DIVIDEND` / `INTEREST`: `amount` is positive, `quantity_change` is `0.0`.
- `LIABILITY` / `CREDIT_CARD`: store debt as negative balances (`-1500.0`); new debt charges are negative (`WITHDRAW`), repayments are positive (`DEPOSIT`).
- Foreign-currency `CASH` `DEPOSIT` / `INITIAL`: supply `source_amount` (in base currency, e.g. TWD) and `exchange_rate` to track weighted-average FX cost basis accurately.
"""
