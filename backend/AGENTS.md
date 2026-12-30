# Backend (`backend/`) Agent Guide

## Scope & Architecture
- FastAPI + **synchronous** SQLAlchemy 2.0 (`psycopg` v3 / SQLite) + Alembic + `fastapi-core@v0.3.0` + in-process Streamable HTTP MCP (`mcp>=2.0.0`), Python `>=3.12`.
- Layering / Folder Map:
  - `main.py`: FastAPI factory (`create_app`), ASGI middleware stack, router mounts, health router, brand icons.
  - `src/api/`: HTTP routers (`/api/{assets,transactions,snapshots,market,users,tokens,friend-codes,admin/friend-codes}`). Keep thin; delegate business logic to `src/services/`.
  - `src/services/`: Domain services (`asset_service`, `transaction_service`, `inventory_accounting`, `funding_ledger`, `market`, `snapshot_service`, `user_service`, `friend_code_service`, `token_service`).
  - `src/core/`: Cross-cutting primitives (`decimal_utils`, `logging`, `oauth_wiring`, `rate_limit`, `time`).
  - `src/dependencies/auth.py`: Async bearer auth chain (`fd_pat_*` -> `fd_oat_*` -> reject other `fd_*` -> DEV -> Firebase) and privilege-separation guards.
  - `src/mcp/`: Stateless Streamable HTTP `POST /mcp` (`runtime.py`), 13 tools (`tools.py`), and `/llms.txt` + `/gpt-openapi.json` (`discovery.py`).
  - `src/models.py`, `src/schemas.py`, `src/database.py`: ORM models (incl. `create_oauth_models(Base, user_fk="users.uid")`), Pydantic v2 DTOs, and sync engine/session factory.

## Project-Specific Conventions & Gotchas
- **Sync SQLAlchemy in Async FastAPI**: Never share a request `Session` across threads or hold it open during slow `yfinance` calls. `dependencies/auth.py` runs sync DB/Firebase lookups via `run_in_threadpool`; `src/mcp/runtime.py` closes the auth session before tool dispatch and uses `run_in_tool_db` for thread-local sessions.
- **Ledger Precision & Timezone**: Use `src/core/decimal_utils.py` (`Numeric(20,8)` qty/rate/cost, `Numeric(18,4)` amounts, `ROUND_HALF_UP`). Persist timestamps as UTC-aware (`UTCDateTime`), and compute daily snapshot dates via `app_today()` (`Asia/Taipei`, `UTC+8`).
- **Fail-Closed Defaults**: `APP_ENV` defaults to `"PROD"` (disabling `/docs`, `/redoc`, `/openapi.json`, and `DEV_USER_ID` bypass); `TRUSTED_PROXY_HOPS=0`; `CRON_SECRET` unset returns `503`; missing FX rates abort snapshots and never fall back to `1.0`.
- **OAuth & Middleware Ordering**: `fastapi-core@v0.3.0` (pinned GitHub Release wheel; no `git` required in Docker builds) provides `EdgeSecurityMiddleware`, `PublicOAuthCorsMiddleware`, `SlidingWindowRateLimiter`, origin helpers (`validate_http_origin`, `resolve_public_origin`), structured logging with `SecretRedactionFilter`/`redact_secrets` (incl. `exc_info` tracebacks), `CircuitBreaker`/`UpstreamUnavailableError`, `build_pruned_openapi_schema`, `build_bearer_challenge`, health probes, and OAuth 2.1 (`src/core/oauth_wiring.py`). Keep `PublicOAuthCorsMiddleware` registered last (outermost) and scoped solely to public OAuth/MCP paths.
- **Pure Alembic Migrations**: Never call `Base.metadata.create_all` in runtime startup. PostgreSQL uses `prepare_threshold=None` (PgBouncer-safe) and `pg_advisory_xact_lock(7391846251904218)` in `alembic/env.py`; SQLite enforces `PRAGMA foreign_keys=ON`.

## Commands (run from `backend/`)
- Install / Sync: `uv sync --frozen --extra dev`
- Lint & Type-check: `uv run ruff check . && uv run mypy src main.py tests`
- Tests: `uv run pytest -q` (warnings treated as errors for `DeprecationWarning`)
- Alembic round-trip: `DATABASE_URL="sqlite:///./ci_alembic.db" uv run alembic upgrade head && DATABASE_URL="sqlite:///./ci_alembic.db" uv run alembic check && DATABASE_URL="sqlite:///./ci_alembic.db" uv run alembic downgrade base && DATABASE_URL="sqlite:///./ci_alembic.db" uv run alembic upgrade head && rm -f ci_alembic.db`
