# Growpilot (`fiance-dashboard`)

Personal wealth & multi-currency portfolio tracker featuring an Angular SignalStore dashboard, FastAPI + SQLAlchemy 2 backend, daily net-worth snapshots, interactive Release Notes, and a Remote Streamable HTTP MCP server for AI assistants.

## Architecture

- **Backend (`backend/`)**: Python 3.12, FastAPI, `fastapi-core@v0.3.0` (GitHub Release wheel — edge security, origin validation, structured logging with secret/traceback redaction, health probes, circuit breaker, sliding-window rate limiting, OpenAPI pruning, MCP OAuth 2.1 Authorization Server), SQLAlchemy 2.0 (`Mapped[...]`), Pydantic v2 (`pydantic-settings`), Alembic migrations, Firebase Admin Auth + OAuth 2.1 (`fd_oat_...` / `fd_ort_...`) + Personal API Tokens (`fd_pat_...`), Remote MCP (`POST /mcp`, `GET /llms.txt`), `yfinance` market quotes/FX.
- **Frontend (`frontend/`)**: Angular 22 standalone components, Signals & modular NgRx `SignalStore`, Signal Forms & Reactive Forms (zero `FormsModule`), `ngx-echarts`, Angular Service Worker PWA, interactive `/oauth/consent` flow, Vitest unit tests, ESLint + `angular-eslint`.
- **Hosting & Containers**: Firebase Hosting (`firebase.json` with `/api/**`, `/mcp`, `/llms.txt`, `/gpt-openapi.json`, `/.well-known/oauth-*`, and exact `/oauth/{register,authorize,token,revoke}` Cloud Run rewrites while keeping `/oauth/consent` in the SPA, plus strict AOT CSP), multi-stage non-root `backend/Dockerfile`, and `docker-compose.yaml`.

## Environment Variables (`backend/`)

| Variable | Default | Description |
|---|---|---|
| `APP_ENV` | `PROD` | Runtime mode (`DEV` or `PROD`). Fails closed in `PROD` (docs disabled, rate limits on, sanitized errors). |
| `DATABASE_URL` | `sqlite:///./assets.db` | SQLAlchemy connection URL (`postgres://` and bare `postgresql://` are normalized to `postgresql+psycopg://`). |
| `CORS_ORIGINS` | `http://localhost:4200` | Comma-separated explicit origin allowlist (`*` is rejected). |
| `PUBLIC_BASE_URL` | *(unset)* | Canonical public origin for OAuth 2.1 issuer/resource metadata and MCP `serverInfo.icons` (required `https://` in `PROD`; fails closed with `503` on OAuth endpoints if unset in `PROD`). |
| `FRONTEND_BASE_URL` | *(unset)* | Frontend origin hosting `/oauth/consent` (`https://` in `PROD`; defaults to `http://localhost:4200` in `DEV` or first `https://` CORS origin in `PROD`). |
| `TRUSTED_PROXY_HOPS` | `0` | Number of trusted reverse-proxy hops appending real client IPs to `X-Forwarded-For` (`0` = direct socket IP; `1` = direct Cloud Run; `2` = Firebase Hosting → Cloud Run). |
| `CRON_SECRET` | *(unset)* | Required header `X-Cron-Secret` for `POST /api/snapshots/capture-all`. |
| `OWNER_EMAILS` | `""` | Comma-separated emails automatically granted `OWNER` role. |
| `ADMIN_EMAILS` | `""` | Comma-separated emails granted `ADMIN` role (`OWNER` takes precedence). |
| `LOGO_DEV_TOKEN` | *(unset)* | Optional `logo.dev` token used when resolving stock profile logos. |
| `RATE_LIMIT_ENABLED` | `PROD: true`, `DEV: false` | Override sliding-window rate limiting on market, OAuth, and auth-action endpoints. |
| `DEV_USER_ID` | *(unset)* | Local dev bearer override honored **only** when `APP_ENV=DEV`. |

## Local Development

### Backend

```bash
cd backend
uv sync --extra dev
uv run alembic upgrade head
APP_ENV=DEV DEV_USER_ID=local-dev uv run uvicorn main:app --reload --port 8000
```

Run backend verification:

```bash
cd backend
uv run ruff check .
uv run mypy src main.py tests
uv run pytest -v
```

### Frontend

```bash
cd frontend
npm ci
npm start
```

Run frontend verification:

```bash
cd frontend
npm run lint
npx tsc -p tsconfig.app.json --noEmit
npx tsc -p tsconfig.spec.json --noEmit
npx ng test --watch=false
npm run build
```

### Docker Compose

```bash
docker compose up --build api
# Or include local PostgreSQL:
docker compose --profile postgres up --build
```

## Remote MCP (OAuth 2.1 & Personal API Tokens)

1. **OAuth 2.1 Auto-Connect (Recommended)**: Connect any OAuth 2.1 Remote MCP client to `POST <API_URL>/mcp`. The server advertises RFC 9728 (`/.well-known/oauth-protected-resource/mcp`), RFC 8414 (`/.well-known/oauth-authorization-server`), and RFC 7591 Dynamic Client Registration (`POST /oauth/register`) with mandatory PKCE (`S256`) and interactive consent at `/oauth/consent`. Manage or revoke connected apps in **Settings -> AI 助理與 API 存取**.
2. **Personal API Token (`fd_pat_...`) Fallback**: Open **Settings -> AI 助理與 API 存取**, generate a Personal API Token (`fd_pat_...`), and send `Authorization: Bearer fd_pat_...`.
3. Public discovery guide: `GET <API_URL>/llms.txt` and curated OpenAPI schema `GET <API_URL>/gpt-openapi.json`.
4. Project Agent Skills live under `.agents/skills/finance-dashboard/` and `.agents/skills/finance-dashboard-release/`.

## Release Notes Workflow

Root `releases.json` is the single source of truth for `CHANGELOG.md`, frontend generated release notes, and PWA `ngsw-config.json` update payloads:

```bash
node scripts/sync-releases.mjs
node scripts/sync-releases.mjs --check
```

## Deployment & Tag Auto-Release

Pushing a semantic version tag (`v*`) automatically triggers GitHub Release creation (`.github/workflows/release.yml`), Firebase Hosting frontend deployment (`.github/workflows/deploy-web.yml`), and Google Cloud Run native continuous deployment (`finance-backend` via Cloud Build on `^v.*` tags).

- Full setup guide (Cloud Run env vars & continuous deployment, `FIREBASE_SERVICE_ACCOUNT`, local testing): [`docs/DEPLOY.md`](docs/DEPLOY.md)
- Backend env template: [`backend/.env.example`](backend/.env.example)