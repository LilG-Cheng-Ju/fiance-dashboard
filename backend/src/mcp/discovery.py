"""Public /llms.txt discovery endpoint for AI assistants."""
# ruff: noqa: E501

from fastapi import APIRouter, Depends, Request
from fastapi.responses import PlainTextResponse

from src.core.rate_limit import limit_by_ip

discovery_router = APIRouter(tags=["mcp"])


def _resolve_public_origin(request: Request) -> str:
    base = str(request.base_url).rstrip("/")
    forwarded_proto = (
        request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    )
    if forwarded_proto == "https" and base.startswith("http://"):
        return "https://" + base[len("http://") :]
    return base


@discovery_router.get(
    "/llms.txt",
    response_class=PlainTextResponse,
    dependencies=[Depends(limit_by_ip("market"))],
)
async def llms_txt(request: Request) -> str:
    """Public English guide enabling AI assistants to integrate with Finance Dashboard."""
    base = _resolve_public_origin(request)
    return f"""# Finance Dashboard — AI Assistant Integration Guide

Finance Dashboard is a multi-currency personal asset, liability, transaction ledger, and net-worth tracking platform.

## 1. Authentication
Ask the user for their Personal API Token (`fd_pat_...`), created in Finance Dashboard -> Settings -> API Tokens.
Send it on every request as:
`Authorization: Bearer fd_pat_...`

Available permission scopes:
- `assets:read` — read portfolio summary and asset holdings
- `assets:write` — create/update/delete assets and capture daily snapshots
- `transactions:read` — read transaction history for an asset
- `transactions:write` — record or roll back transactions
- `snapshots:read` — read historical daily net-worth snapshots

Note: Personal API Tokens cannot call interactive account or admin routes (`/api/tokens`, `/api/users/*/role`, `/api/users/me/mark-prompt-seen`, `/api/friend-codes/redeem`).

## 2. Option A — Remote MCP (Recommended)
Endpoint: `POST {base}/mcp` (Official Stateless Streamable HTTP / JSON-RPC 2.0)
Required Headers:
- `Authorization: Bearer <TOKEN>`
- `Content-Type: application/json`
- `Accept: application/json, text/event-stream`

Available MCP tools (8 total):
1. `get_portfolio_summary(base_currency="TWD", include_live_prices=True)` [`assets:read`] — Aggregate active holdings into `total_net_worth` (only `include_in_net_worth=True`), `breakdown_by_type`, `asset_count`, and per-asset valuations (falls back cleanly to `average_cost` and `1.0` FX if offline).
2. `list_assets(asset_type=None, include_archived=False)` [`assets:read`] — List owned assets, optionally filtered by `asset_type` and archived visibility.
3. `create_asset(name, asset_type, currency="TWD", symbol=None, initial_quantity=0.0, initial_total_cost=0.0, include_in_net_worth=True, region=None, note=None, source_asset_id=None, source_amount=None, exchange_rate=1.0)` [`assets:write`] — Create an asset and optional genesis `INITIAL` transaction (with optional funding deduction).
4. `update_asset(asset_id, name=None, symbol=None, include_in_net_worth=None)` [`assets:write`] — Partially update an owned asset.
5. `list_snapshots(start_date=None, end_date=None, limit=90)` [`snapshots:read`] — Fetch daily net-worth trend snapshots (`YYYY-MM-DD`).
6. `capture_snapshot(snapshot_date=None)` [`assets:write`] — Compute and upsert the user's daily net-worth snapshot (defaults to today).
7. `list_asset_transactions(asset_id, limit=50)` [`transactions:read`] — List recent ledger entries for an owned asset.
8. `add_transaction(asset_id, transaction_type, amount, quantity_change=0.0, price_at_transaction=None, exchange_rate=1.0, source_asset_id=None, source_amount=None, source_currency=None, note=None, transaction_date=None)` [`transactions:write`] — Record a ledger mutation and optional linked transfer.

## 3. Option B — REST API (`/api`)
Base URL: `{base}/api`
Key endpoints:
- `GET /api/assets/` (`assets:read`) — list all owned assets
- `POST /api/assets/` (`assets:write`) — create a new asset
- `PATCH /api/assets/{{asset_id}}` (`assets:write`) — update asset fields
- `DELETE /api/assets/{{asset_id}}` (`assets:write`) — delete an asset and its transactions
- `GET /api/assets/{{asset_id}}/transactions?limit=20` (`transactions:read`) — list transactions for an asset
- `POST /api/transactions` (`transactions:write`) — record a transaction
- `DELETE /api/transactions/{{transaction_id}}` (`transactions:write`) — delete a transaction and roll back balance effects
- `GET /api/snapshots?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD` (`snapshots:read`) — query historical net-worth snapshots
- `GET /api/market/stock/{{ticker}}?region=US|TW|JP` (public, IP rate-limited) — fetch live stock quote
- `GET /api/market/rate?from_curr=USD&to_curr=TWD` (public, IP rate-limited) — fetch live FX rate
- `GET /api/users/me` (authenticated) — inspect caller profile

## 4. Accounting Sign & FX Conventions
- **Market assets (`STOCK`, `CRYPTO`, `GOLD`)**: `book_value` stores total cost basis in the asset's native currency; `average_cost = book_value / quantity`.
  - `BUY`: negative `amount` (total cost spent, e.g. `-600.0`) and positive `quantity_change` (e.g. `10.0`).
  - `SELL`: positive `amount` (proceeds received, e.g. `600.0`) and negative `quantity_change` (e.g. `-4.0`); computes `realized_pnl` and archives the asset (`ARCHIVED`) when quantity reaches `0`.
  - `DIVIDEND`: positive `amount` with `quantity_change = 0.0`.
- **Simple assets (`CASH`, `PENDING`, `LIABILITY`, `CREDIT_CARD`)**: `book_value` and `quantity` both store the native balance.
  - `LIABILITY` and `CREDIT_CARD` represent debt with **negative** balances (e.g. `-1500.0`); new charges use negative `amount` (`WITHDRAW`) and repayments use positive `amount` (`DEPOSIT`).
  - Foreign-currency `CASH` tracks weighted-average FX cost basis in `average_cost` (base currency TWD per 1 unit of foreign currency); pass `source_amount` (in base currency) and `exchange_rate` on `DEPOSIT` / `INITIAL`.
- **Linked transfers (`source_asset_id`)**: passing `source_asset_id` (and optional `source_amount`) deducts funds (`TRANSFER_OUT`) on `BUY`/`DEPOSIT`/`INITIAL` and credits proceeds (`TRANSFER_IN`) on `SELL`/`WITHDRAW`.
- **Net worth**: `total_net_worth` sums only active assets where `include_in_net_worth=True`, converted into the target currency (`TWD` for persisted daily snapshots).
"""
