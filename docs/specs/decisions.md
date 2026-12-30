# Growpilot Architectural Decision Log (`decisions.md`)

Concise registry of high-stakes, non-obvious architectural trade-offs verified against the `v2.3.1` codebase. Every domain spec must conform to these decisions.

---

## ADR-001: Synchronous SQLAlchemy 2.0 + Threadpool Isolation & `fastapi-core@v0.3.0` (`2026-12-30`) — `Accepted`
- **Context**: Growpilot's backend was built on synchronous SQLAlchemy 2.0 (`psycopg` v3 / SQLite) and blocking `yfinance` calls while adopting async FastAPI endpoints, in-process MCP (`mcp>=2.0.0`), and shared OAuth 2.1 / edge-security / resilience / observability / OpenAPI primitives from `LilG-Cheng-Ju/fastapi-core`.
- **Decision**:
  - Keep synchronous SQLAlchemy 2.0 (`SessionLocal`, `get_db`) and pin `fastapi-core@v0.3.0` via its GitHub Release wheel URL (`fastapi_core-0.3.0-py3-none-any.whl` in `backend/pyproject.toml` / `backend/uv.lock`), removing the `git` apt dependency from `backend/Dockerfile` (`builder` and `dev` stages). `fastapi-core@v0.3.0` supports sync SQLAlchemy sessions in `OAuthService` and `create_health_router`, and centralizes `CircuitBreaker`/`UpstreamUnavailableError`, `configure_logging`/`SecretRedactionFilter`/`redact_secrets`, `validate_http_origin`/`resolve_public_origin`, `build_bearer_challenge`, and `build_pruned_openapi_schema`.
  - Isolate blocking work from the asyncio event loop: `dependencies/auth.py` offloads DB and Firebase verification via `run_in_threadpool`; `src/mcp/runtime.py` explicitly closes the auth-phase DB session before tool dispatch and runs sync DB callbacks inside `asyncio.to_thread` with fresh thread-local sessions (`run_in_tool_db`).
  - Enforce pure Alembic schema evolution (`backend/alembic/versions/`) with SQLite `PRAGMA foreign_keys=ON`, PostgreSQL `prepare_threshold=None` (PgBouncer-safe), and `pg_advisory_xact_lock(7391846251904218)` to serialize Cloud Run startups.
- **Alternatives Rejected**: Full rewrite to `AsyncSession`/`asyncpg` (high churn across 9 services with minimal benefit while `yfinance` remains blocking); installing `fastapi-core` from git (requires `git` in Docker builds and slows/complicates container builds); duplicating OAuth/edge-security/circuit-breaker/logging/OpenAPI code inside `backend/` (drift risk across repos).
- **Consequences**: Zero pool starvation during slow market calls, lean git-free Docker builds, and shared hardened infrastructure via `fastapi-core@v0.3.0`, at the cost of requiring strict discipline to never share a `Session` across threads.

## ADR-002: Fixed-Point `Numeric(20,8)` / `Numeric(18,4)` Ledger & Fail-Closed Market/FX Valuation (`2026-12-29`) — `Accepted`
- **Context**: Binary floats introduce cumulative drift across fractional shares, crypto, and FX conversions; silently defaulting failed FX lookups to `1.0` corrupts multi-currency net worth and historical snapshots.
- **Decision**:
  - Persist quantities, prices, average costs, and FX rates as `Numeric(20, 8)` (`RATE_QTY_QUANT = 0.00000001`) and monetary balances/amounts/PnL as `Numeric(18, 4)` (`AMOUNT_QUANT = 0.0001`) using `ROUND_HALF_UP` via `src/core/decimal_utils.py`.
  - Reject `bool`, `NaN`, `Inf`, and non-positive quotes/rates in `src/services/market.py`, guarded by a shared 5-failure/30s `CircuitBreaker`, `10s` `ThreadPoolExecutor` timeout, `TTLCache` (`120s` quotes, `300s` FX), and `3x` capped-backoff retries for FX.
  - Maintain zero hardcoded fallback FX rates: backend `SnapshotService` aborts a user's snapshot on FX failure (while falling back to `average_cost` on stock quote failure), and frontend `asset-performance.utils.ts` marks `fxUnavailable = true` (`baseMarketValue = null`) to exclude unpriced foreign assets from net worth with a retry banner.
- **Alternatives Rejected**: `Float` columns (rounding drift); silent `1.0` or hardcoded static FX fallbacks (severe net-worth distortion).
- **Consequences**: Exact financial reconciliation and corruption-free net-worth reporting, at the cost of requiring callers to handle missing-FX states and retry banners when `yfinance` is degraded.

## ADR-003: Moving-Average Inventory Accounting & Linked Funding Ledger Rollbacks (`2026-12-29`) — `Accepted`
- **Context**: Users need realized/unrealized PnL for stocks/crypto/gold, FX-basis tracking for foreign cash accounts, and automatic cash deduction/crediting when funding purchases or receiving sale proceeds—plus clean rollback when deleting mistaken entries.
- **Decision**:
  - Partition `AssetType` into `MARKET_ASSET_TYPES` (`STOCK`, `CRYPTO`, `GOLD`) using moving-average cost basis (`inventory_accounting.py`) and `SIMPLE_ASSET_TYPES` (`CASH`, `PENDING`, `LIABILITY`, `CREDIT_CARD`) tracking book value directly (plus weighted-average FX cost for foreign `CASH`).
  - Reject oversells beyond `QTY_EPSILON = 1e-6`, archive market assets at zero quantity, and reactivate on subsequent buys.
  - Link optional `source_asset_id` deductions (`TRANSFER_OUT`) and `SELL`/`WITHDRAW` destination credits (`TRANSFER_IN`) via `Transaction.related_transaction_id` (`funding_ledger.py`); deleting a primary transaction recursively rolls back linked entries in a single DB transaction (while deleting a funded asset rolls back its direct 1-hop linked funding transactions).
- **Alternatives Rejected**: FIFO lot tracking (higher UX/schema complexity); unlinked manual double-entry (frequent user balance drift).
- **Consequences**: Self-consistent balances and deterministic rollbacks on primary deletes, with accepted trade-off that `related_transaction_id` is one-way (primary -> funding leg) and transaction edits are modeled as delete + re-add.

## ADR-004: Firebase Hosting Proxy, In-Process MCP OAuth 2.1 & Human-vs-Agent Isolation (`2026-12-29`) — `Accepted`
- **Context**: AI clients (Claude, ChatGPT, Gemini, CLI agents) require standard OAuth 2.1 discovery (`/.well-known/oauth-*`), DCR, PKCE `S256`, and Streamable HTTP `/mcp` on a single public origin, while administrative and credential-management actions must remain unreachable by automated agents.
- **Decision**:
  - Serve the Angular PWA on Firebase Hosting (`firebase.json`) and rewrite `/api/**`, `/mcp`, `/llms.txt`, `/gpt-openapi.json`, `/.well-known/oauth-*`, and `/oauth/{register,authorize,token,revoke}` to Cloud Run (`finance-backend`), matching `ngsw-config.json` `navigationUrls` exclusions so the Service Worker never hijacks backend/OAuth routes.
  - Run `fastapi_core.oauth` in-process (`src/core/oauth_wiring.py`, `fd_{cid,ocs,ocd,oat,ort}_*` SHA-256 hashed tokens) with outermost `PublicOAuthCorsMiddleware` (`*`, no credentials) strictly scoped to public OAuth/MCP endpoints, while `/api/*` retains credentialed `CORS_ORIGINS`.
  - Enforce a strict bearer priority (`fd_pat_*` -> `fd_oat_*` -> reject other `fd_*` -> `DEV` -> Firebase) and gate PAT CRUD, OAuth consent/grants, friend-code redemption, and `/api/admin/*` behind `require_human_user` (`FIREBASE | DEV` only).
- **Alternatives Rejected**: Separate OAuth/MCP sidecar service (extra Cloud Run cost and auth drift); allowing PAT/OAuth tokens to mint tokens or change roles (privilege-escalation risk).
- **Consequences**: One-click AI OAuth connections on a single domain with strong privilege isolation, requiring `PUBLIC_BASE_URL` (and `FRONTEND_BASE_URL` or an `https://` entry in `CORS_ORIGINS`) in `PROD` (fail-closed `503` otherwise).

## ADR-005: Daily Idempotent Snapshots (`Asia/Taipei`) & Fail-Closed `X-Cron-Secret` (`2026-12-29`) — `Accepted`
- **Context**: Historical net-worth trend charts require consistent daily valuation points across all active users triggered by Cloud Scheduler without exposing user auth tokens to the scheduler or duplicating rows on retries.
- **Decision**:
  - Persist one `AssetSnapshot` row per `(user_id, snapshot_date)` enforced by `UniqueConstraint("_user_date_uc")`, using explicit `Asia/Taipei` (`UTC+8`) business dates (`app_today()`).
  - Authenticate `POST /api/snapshots/capture-all` with `X-Cron-Secret` compared via `secrets.compare_digest` (UTF-8 encoded), failing closed with `503` if `CRON_SECRET` is unset and `403` if mismatched, and isolating per-user exceptions (`db.rollback()`, incrementing `failed`) without leaking UIDs or tracebacks.
- **Alternatives Rejected**: UTC midnight cutoffs (splits Taiwan trading days across two calendar dates); unauthenticated cron endpoint or failing the entire batch on one user's FX error.
- **Consequences**: Safe Cloud Scheduler retries and predictable Taiwan-day history, with accepted trade-off that snapshot rollups are currently normalized to `"TWD"`.

## ADR-006: Zoneless Angular 22, NgRx SignalStores & `DESIGN.md` Precision Steel Blue Gate (`2026-12-29`) — `Accepted`
- **Context**: The dashboard updates multiple reactive views (live quotes, FX rates, asset filters, ECharts trends/pies, modals) and targets a calm, high-contrast private-banking aesthetic across light and dark modes without FOUC.
- **Decision**:
  - Use `provideZonelessChangeDetection()`, standalone Signals components, and `@ngrx/signals` `signalStore` slices with `loadSeq` stale-response guards and `@angular/cdk` overlays/menus/dialogs (no Angular Material).
  - Enforce `DESIGN.md` (`_tokens.scss` semantic CSS variables, `tabular-nums`, max font-weight `600`, light/dark sibling tokens) booted via CSP-safe synchronous `<script src="theme-init.js">` (zero inline scripts) before `ThemeService.init()`.
- **Alternatives Rejected**: Zone.js global change detection (unnecessary overhead with ECharts/polling); inline theme boot script (violates strict Firebase Hosting CSP `script-src 'self'`).
- **Consequences**: Removes Zone.js change-detection overhead on ECharts and polling ticks and achieves CSP-compliant Zero-FOUC theming, requiring strict adherence to `DESIGN.md` tokens and `OnPush`/Signal reactivity in all UI changes.
