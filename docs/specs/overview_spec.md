# Growpilot System Overview Specification

- **Status:** `Approved`
- **Version Baseline:** `2.3.1` (`releases.json`, `frontend/package.json`, `backend/src/config/settings.py`)
- **Last Updated:** `2026-12-30`
- **Primary Sources:** `backend/main.py`, `backend/src/models.py`, `frontend/src/app/app.routes.ts`, `firebase.json`

## 1. Purpose & System Boundaries
Growpilot (`fiance-dashboard`) is a personal multi-currency wealth, ledger, and net-worth analytics platform pairing an Angular 22 Zoneless PWA (`frontend/`) with a FastAPI + synchronous SQLAlchemy 2.0 backend (`backend/`), an in-process OAuth 2.1 Authorization Server (`fastapi-core@v0.3.0`), and a stateless Streamable HTTP Remote MCP server (`POST /mcp`).

| Boundary | Surface / Protocol | Auth & Access Model | Key Constraints |
|---|---|---|---|
| **Web Client** | `frontend/` Angular 22 SPA/PWA (`/login`, `/dashboard`, `/oauth/consent`, `/admin/users`, modals, PWA `update-toast` & `release-notes-modal`) | Firebase Auth ID token attached by `authInterceptor` to trusted `/api/*` (excluding `/api/market/stock/*` and `/api/market/rate`); `authGuard`, `loginGuard`, `adminGuard`, `oauthConsentGuard` (strict live `/api/users/me`) | Zoneless Signals + `@ngrx/signals` SignalStores; ECharts analytics; `DESIGN.md` Precision Steel Blue Light/Dark tokens (`theme-init.js` Zero-FOUC); PWA `ngsw-config.json` excludes `/api/**`, `/mcp`, `/.well-known/**`, `/oauth/*` |
| **REST API** | `backend/` under `/api/*` (`assets`, `transactions`, `snapshots`, `market`, `users`, `tokens`, `friend-codes`, `admin/friend-codes`, `oauth`, `admin/oauth`) | Bearer chain: `fd_pat_*` PAT -> `fd_oat_*` OAuth -> reject other `fd_*` -> `DEV` bypass (`APP_ENV=DEV` only) -> Firebase ID token; RBAC (`OWNER \| ADMIN \| FRIEND \| PAID \| USER`) + 5 financial scopes + `require_human_user` isolation | `APP_ENV=PROD` fail-closed default; `Cache-Control: no-store` on `/api`, `/mcp`, `/oauth/`; strict `CORS_ORIGINS` (no `*`); `/api/market/*` is public IP-rate-limited |
| **AI / Remote MCP & OAuth 2.1** | `POST /mcp` (`13` tools), `GET /llms.txt`, `GET /gpt-openapi.json`, `GET /.well-known/oauth-*`, `POST /oauth/{register,token,revoke}`, `GET /oauth/authorize` | `/mcp` requires `require_mcp_auth_context` (RFC 9728 `WWW-Authenticate` via `build_bearer_challenge` on `401`) + per-tool scopes; OAuth consent/grants & PAT CRUD require `require_human_user`; discovery & OAuth endpoints are IP-rate-limited | Stateless Streamable HTTP JSON-RPC; `PublicOAuthCorsMiddleware` (`*`, no credentials) strictly scoped to public OAuth/MCP paths; `/gpt-openapi.json` prunes admin/auth/cron routes and unreferenced schemas via `build_pruned_openapi_schema` |
| **Cron / Batch** | `POST /api/snapshots/capture-all` | `X-Cron-Secret` header verified via `secrets.compare_digest`; fails closed with `503` when `CRON_SECRET` is unset, `403` when invalid | Captures daily snapshots for all `User.is_active=True` accounts in `Asia/Taipei` (`UTC+8`); per-user isolation on FX failure |
| **Ops & Hosting** | `GET /`, `GET /healthz`, `GET /readyz`, brand icons (`/favicon.*`, `/icon-192.png`, `/apple-touch-icon.png`), `DEV`-only `/docs`, `/redoc`, `/openapi.json`; Firebase Hosting (`firebase.json`) -> Cloud Run (`finance-backend`, `asia-east1`) | Probes & brand icons unauthenticated; Swagger/OpenAPI disabled (`404`) when `APP_ENV=PROD` | `/readyz` runs bounded `2.0s` `SELECT 1` (`503` on failure); Docker `HEALTHCHECK` probes `/healthz` using `PORT` (default `8080`); `EdgeSecurityMiddleware` adds `X-Request-ID`, strict CSP, and masks `500`s; Firebase Hosting rewrites `/api/**`, `/mcp`, `/llms.txt`, `/gpt-openapi.json`, `/.well-known/oauth-*`, `/oauth/{register,authorize,token,revoke}` |
| **Persistence** | Sync SQLAlchemy 2.0 (`sqlite` local/CI, `postgresql+psycopg` prod) + Alembic (`backend/alembic/versions/`) | Pure Alembic migrations (no runtime `create_all`) | `Numeric(20,8)` qty/rate/cost, `Numeric(18,4)` amounts; `UTCDateTime` (UTC-aware); SQLite `PRAGMA foreign_keys=ON`; PostgreSQL `prepare_threshold=None` + `pg_advisory_xact_lock` |
| **External Upstreams** | Firebase Admin (`verify_id_token`), `yfinance` (stock/crypto/gold quotes, USD-triangulated FX, company websites), `img.logo.dev` (publishable token URLs) | Blocking `yfinance` calls run in 8-worker `ThreadPoolExecutor` (`10s` timeout) behind shared `fastapi-core` `CircuitBreaker` (`5` failures / `30s` recovery) | Fail-closed FX (never falls back to `1.0` or hardcoded rates); `TTLCache` (`120s` quotes, `300s` FX); FX retries `3x` with capped backoff (`0.5s`, `1.0s`) |

## 2. Core Domain Entities
| Entity | Table | Owner / Parent | Core Invariant |
|---|---|---|---|
| `User` | `users` | Root (`uid`, Firebase UID) | Unique nullable `email`, RBAC `role` (`OWNER \| ADMIN \| FRIEND \| PAID \| USER`), `is_active`, `has_seen_friend_code_prompt`, UTC timestamps |
| `FriendCode` | `friend_codes` | Optional `User` (`used_by_uid`) | Unique `G-FRIEND-*` code; atomic single-use redemption upgrades `USER` -> `FRIEND` |
| `Asset` | `assets` | `User` (`user_id`) | `asset_type` (`CASH \| STOCK \| CRYPTO \| GOLD \| LIABILITY \| CREDIT_CARD \| PENDING`), `status` (`ACTIVE \| ARCHIVED`), `include_in_net_worth`, `Numeric(20,8)` `quantity`/`average_cost`, `Numeric(18,4)` `book_value`, ISO-4217 `currency`, optional `symbol` & `meta_data` |
| `Transaction` | `transactions` | `Asset` (`asset_id`, cascade delete) + `User` | `transaction_type` (`10` enum values), `Numeric(18,4)` `amount`/`source_amount`/`balance_after`/`realized_pnl`, `Numeric(20,8)` `quantity_change`/`price_at_transaction`/`exchange_rate`, optional `related_transaction_id` linking funding leg |
| `AssetSnapshot` | `asset_snapshots` | `User` (`user_id`) | Unique `(user_id, snapshot_date)` (`_user_date_uc`), `Numeric(18,4)` `total_net_worth` (TWD), JSON `breakdown` by `AssetType` |
| `ApiToken` | `api_tokens` | `User` (`user_id`, `ON DELETE CASCADE`) | `fd_pat_*` SHA-256 `token_hash`, 14-char `token_prefix`, `scopes` subset of 5 financial scopes, max `20` non-revoked tokens/user |
| `OAuth*` (`5` tables) | `oauth_{clients,auth_requests,grants,authorization_codes,tokens}` | `User` (`users.uid`) via `create_oauth_models` | `fd_{cid,ocs,ocd,oat,ort}_*` SHA-256 hashed secrets/codes/tokens, PKCE `S256`, rotating refresh tokens with reuse revocation |

## 3. Global Non-Goals
- **No automated brokerage execution or banking sync**: Growpilot is a manual/agent-assisted portfolio ledger; it never places trades or initiates bank transfers.
- **No guessed or hardcoded fallback FX rates**: Missing or invalid upstream FX rates fail closed (`400`/`503` on API, snapshot abort for affected user, `fxUnavailable` exclusion in UI net worth).
- **No multi-user shared portfolios**: Every `Asset`, `Transaction`, `AssetSnapshot`, `ApiToken`, and `OAuthGrant` belongs strictly to a single `User` (cross-user access returns `404`).
- **No runtime DDL or in-place transaction edits**: Schema evolution uses Alembic exclusively, and ledger corrections are performed via transaction deletion (with atomic rollback) + re-entry rather than `PATCH /api/transactions`.
