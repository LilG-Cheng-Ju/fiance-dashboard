---
name: finance-dashboard
description: >-
  Manage personal multi-currency assets, portfolio net-worth summaries, ledger
  transactions with moving-average cost basis and funding deductions, and daily
  net-worth snapshots through Growpilot / Finance Dashboard (Remote MCP or REST API).
---

# Growpilot / Finance Dashboard Agent Skill

Use Growpilot / Finance Dashboard's Remote MCP endpoint (`POST <API_URL>/mcp`) or `/api` REST API with OAuth 2.1 (`Authorization: Bearer fd_oat_...`) or a Personal API Token (`Authorization: Bearer fd_pat_...`) to inspect and manage the user's personal finance ledger.

- **Public AI Guide**: `GET <API_URL>/llms.txt`
- **Curated ChatGPT OpenAPI Schema**: `GET <API_URL>/gpt-openapi.json`
- **Remote MCP (Streamable HTTP / JSON-RPC 2.0)**: `POST <API_URL>/mcp`
- **OAuth 2.1 Discovery (RFC 9728 / 8414 / 7591 DCR)**:
  - `GET <API_URL>/.well-known/oauth-protected-resource/mcp`
  - `GET <API_URL>/.well-known/oauth-authorization-server`
  - `POST <API_URL>/oauth/register`, `GET <API_URL>/oauth/authorize`, `POST <API_URL>/oauth/token`, `POST <API_URL>/oauth/revoke`
- **Connected Apps & Token Management UI**: Settings -> AI 助理與 API 存取 (`GET/DELETE /api/oauth/grants`, `GET/POST/DELETE /api/tokens`, interactive human sessions only)

## Authentication & Scopes

1. **OAuth 2.1 Auto-Connect (Recommended for Remote MCP)**: Calling `POST <API_URL>/mcp` without a token returns `401` with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"`. Complete PKCE (`S256`) consent at `/oauth/consent` to obtain an access token (`fd_oat_...`) and rotating refresh token (`fd_ort_...`). Refresh tokens (`fd_ort_...`) are strictly rejected (`401`) if sent as Bearer credentials.
2. **Personal API Token (`fd_pat_...`) Fallback**: Send `Authorization: Bearer fd_pat_...` for scripts or clients without OAuth support.

Supported scopes (5):

- `assets:read`: `get_portfolio_summary`, `list_assets`, `get_stock_price`, `get_exchange_rate`, `get_user_profile`, `GET /api/assets/`
- `assets:write`: `create_asset`, `update_asset`, `delete_asset`, `capture_snapshot`, `POST/PATCH/DELETE /api/assets/*`
- `transactions:read`: `list_asset_transactions`, `GET /api/assets/{asset_id}/transactions`
- `transactions:write`: `add_transaction`, `delete_transaction`, `POST/DELETE /api/transactions*`
- `snapshots:read`: `list_snapshots`, `GET /api/snapshots`

Both OAuth access tokens (`fd_oat_...`) and PATs (`fd_pat_...`) are blocked (`403`) on interactive human/admin endpoints (`/api/tokens`, `/api/oauth/*`, `/api/admin/*`, `/api/users/*/role`, `/api/users/me/mark-prompt-seen`, `/api/friend-codes/*`).

## Core Data Model

- **Asset (`AssetType`)**:
  - Market assets: `STOCK`, `CRYPTO`, `GOLD` (valued as `quantity * price`, with moving-average cost basis in `average_cost` and total cost in `book_value`).
  - Simple balance assets: `CASH`, `PENDING`, `LIABILITY`, `CREDIT_CARD` (valued via `book_value`; `quantity` mirrors native balance).
  - Status: `ACTIVE` or `ARCHIVED` (automatically archived when a market asset is sold down to `0` and reactivated on subsequent `BUY`).
  - Metadata (`meta_data`): optional `region` (`US`, `TW`, `JP`, `FUND_TW`) for ticker lookup and `note`.
  - Precision: ORM ledger columns store `Decimal` values (`Numeric(18, 4)` for monetary amounts such as `book_value`, `amount`, `source_amount`, `balance_after`, `realized_pnl`, and `AssetSnapshot.total_net_worth`; `Numeric(20, 8)` for quantities, unit prices, `average_cost`, and `exchange_rate`).
- **Transaction (`TransactionType`)**:
  - `INITIAL`, `DEPOSIT`, `WITHDRAW`, `BUY`, `SELL`, `DIVIDEND`, `TRANSFER_OUT`, `TRANSFER_IN`, `ADJUSTMENT`, `INTEREST`.
  - Pass `source_asset_id` (and optional `source_amount`) on `create_asset` or `add_transaction`: deducts (`TRANSFER_OUT`) on `BUY`/`DEPOSIT`/`INITIAL` and credits (`TRANSFER_IN`) on `SELL`/`WITHDRAW`.
- **Daily Snapshot (`AssetSnapshot`)**:
  - Unique per `(user_id, snapshot_date)`. Default calendar date uses explicit **`Asia/Taipei` (`UTC+8`)** (`app_today()`), while ORM timestamps are stored as UTC `DateTime(timezone=True)`. `total_net_worth` sums only `include_in_net_worth=True` active assets in `TWD`; `breakdown` retains included assets plus `LIABILITY`/`CREDIT_CARD` debt categories.

## Accounting Sign, Validation & Fail-Closed FX Conventions

- **Market `BUY`**: negative `amount` (total native cost, e.g. `-600.0`), positive `quantity_change` (`+10.0`).
- **Market `SELL`**: positive `amount` (proceeds received, e.g. `600.0`), negative `quantity_change` (`-4.0`); backend computes `realized_pnl` and **rejects overselling** (`HTTP 400`) when `abs(quantity_change) > asset.quantity`. Deleting a `BUY` that would push held quantity below `0` is also rejected (`HTTP 400`).
- **Income (`DIVIDEND`, `INTEREST`)**: positive `amount`, `quantity_change = 0.0`.
- **Liabilities (`LIABILITY`, `CREDIT_CARD`)**: store debt as **negative** balances (e.g. `-1500.0`); new charges use negative `amount` (`WITHDRAW`) and repayments use positive `amount` (`DEPOSIT`).
- **Foreign-currency `CASH`**: `book_value` tracks native currency balance while `average_cost` tracks weighted-average FX cost basis (`TWD` per 1 foreign unit); supply `source_amount` (in base currency) and `exchange_rate` on `DEPOSIT` or `INITIAL`. Crediting (`TRANSFER_IN`) an empty foreign-currency account without an effective FX rate (no positive `exchange_rate`, no existing `average_cost > 0`, and non-TWD origin) fails closed with **HTTP 400**.
- **Linked Funding Transfers**: `delete_asset` automatically rolls back linked `TRANSFER_OUT` / `TRANSFER_IN` transactions on source/destination accounts and clears dangling `related_transaction_id` references before deleting the asset.
- **Boundary Input Validation**: Numeric API inputs require finite floats (`math.isfinite`) and are quantized to `Decimal` (`Numeric(18, 4)` / `Numeric(20, 8)`); `exchange_rate` defaults to `None` on `create_asset` and `add_transaction` and must be strictly `> 0` when provided; asset names must be non-blank; currencies must be 3-letter ISO-4217 codes (`^[A-Z]{3}$`).
- **Fail-Closed FX Policy**: Both `get_portfolio_summary` and `capture_snapshot` fall back to `average_cost` if a live stock quote is unavailable, **but fail closed** (explicit error; never silently fall back to `1.0`) when live FX conversion for a foreign currency fails or returns a non-finite/`<= 0` rate.

## Remote MCP Tools (13)

All MCP tools include `ToolAnnotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) and live-market calls enforce per-user `"market"` rate limits.

1. `get_portfolio_summary(base_currency="TWD", include_live_prices=True)` [`assets:read`, read-only]
2. `list_assets(asset_type=None, include_archived=False)` [`assets:read`, read-only]
3. `create_asset(name, asset_type, currency="TWD", symbol=None, initial_quantity=0.0, initial_total_cost=0.0, include_in_net_worth=True, region=None, note=None, source_asset_id=None, source_amount=None, exchange_rate=None)` [`assets:write`]
4. `update_asset(asset_id, name=None, symbol=None, include_in_net_worth=None, region=None, note=None)` [`assets:write`, idempotent]
5. `delete_asset(asset_id)` [`assets:write`, destructive] (rolls back linked source/destination funding transfers before deleting)
6. `list_snapshots(start_date=None, end_date=None, limit=90)` [`snapshots:read`, read-only]
7. `capture_snapshot(snapshot_date=None)` [`assets:write`, idempotent]
8. `list_asset_transactions(asset_id, limit=50)` [`transactions:read`, read-only]
9. `add_transaction(asset_id, transaction_type, amount, quantity_change=0.0, price_at_transaction=None, exchange_rate=None, source_asset_id=None, source_amount=None, source_currency=None, note=None, transaction_date=None)` [`transactions:write`]
10. `delete_transaction(transaction_id)` [`transactions:write`, destructive]
11. `get_stock_price(ticker, region="US")` [`assets:read`, read-only]
12. `get_exchange_rate(from_currency, to_currency="TWD")` [`assets:read`, read-only]
13. `get_user_profile()` [`assets:read`, read-only]

## Equivalent REST Endpoints

- Assets: `GET /api/assets/`, `POST /api/assets/`, `PATCH /api/assets/{asset_id}`, `DELETE /api/assets/{asset_id}`
- Transactions: `GET /api/assets/{asset_id}/transactions`, `POST /api/transactions`, `DELETE /api/transactions/{transaction_id}`
- Snapshots: `GET /api/snapshots?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD`
- Market (public): `GET /api/market/stock/{ticker}?region=US|TW|JP`, `GET /api/market/rate?from_curr=USD&to_curr=TWD`
- Profile: `GET /api/users/me`

## Common Workflows

1. **Inspect net worth before mutating**: Call `get_portfolio_summary` and `list_assets` to obtain exact `asset_id` values, currencies, and current balances.
2. **Funded purchase**: When buying a stock or funding a new account from existing cash, pass `source_asset_id` and `source_amount` so cash balances stay reconciled automatically.
3. **End-of-day valuation**: After recording trades or balance updates, call `capture_snapshot()` to upsert today's snapshot and confirm via `list_snapshots`.

## Sync Hygiene

- This repository file (`.agents/skills/finance-dashboard/SKILL.md`) is the **single source of truth** for the `finance-dashboard` agent skill.
- Mirror updates to personal `~/.gemini/config/skills/` only after explicit user confirmation.
