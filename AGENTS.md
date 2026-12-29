# Growpilot (`fiance-dashboard`) Agent Guide

Personal multi-currency asset, ledger, and net-worth platform (`frontend/` Angular 22 PWA + `backend/` FastAPI + Remote MCP & OAuth 2.1, baseline `v2.3.1`).

## Sub-Guides & Gates
- **Backend (`backend/`)**: [backend/AGENTS.md](backend/AGENTS.md) — FastAPI, sync SQLAlchemy 2.0, Alembic, `fastapi-core@v0.2.0`.
- **Frontend (`frontend/`)**: [frontend/AGENTS.md](frontend/AGENTS.md) — Angular 22 Zoneless, NgRx SignalStores, ECharts, PWA.
- **Design System Gate**: [DESIGN.md](DESIGN.md) — mandatory before any UI, layout, token, or chart edit.
- **Cloud Deployment**: [docs/DEPLOY.md](docs/DEPLOY.md) — Cloud Run (`finance-backend`) + Firebase Hosting (`firebase.json`).
- **Repo Skills**: [.agents/skills/finance-dashboard/SKILL.md](.agents/skills/finance-dashboard/SKILL.md), [.agents/skills/finance-dashboard-release/SKILL.md](.agents/skills/finance-dashboard-release/SKILL.md).

## Spec-Driven Development (SDD)
- **Domain Spec Index**: [docs/specs/INDEX.md](docs/specs/INDEX.md) (load only the domain relevant to your task).
- **System Overview**: [docs/specs/overview_spec.md](docs/specs/overview_spec.md)
- **Architecture Decisions**: [docs/specs/decisions.md](docs/specs/decisions.md)
- Read the relevant `<domain>_spec.md` and `decisions.md` before changing behavior; keep `<domain>_spec.md` and `<domain>_test.md` synchronized with code and test edits. Skip SDD for typos, copy tweaks, or pure refactors.

## Verified Commands
- **Release Sync Check (repo root)**: `node scripts/sync-releases.mjs --check`
- **Local API Stack (repo root)**: `docker compose up --build` (add `--profile postgres` for local PostgreSQL 16)
- **Backend (`backend/`)**: `uv sync --frozen --extra dev && uv run ruff check . && uv run mypy src main.py tests && uv run pytest -q`
- **Frontend (`frontend/`)**: `npm ci --no-audit --no-fund && npm run lint && npx tsc -p tsconfig.app.json --noEmit && npx tsc -p tsconfig.spec.json --noEmit && npx ng test --watch=false && npm run build`

## Repo Redlines
- Never hand-edit `CHANGELOG.md`, `frontend/src/app/core/config/release-notes.generated.ts`, `frontend/src/app/core/config/latest-release.generated.ts`, or `frontend/ngsw-config.json` `appData`; update `releases.json` and run `node scripts/sync-releases.mjs`.
- Keep version strings aligned across `releases.json`, `frontend/package.json`, `frontend/src/app/core/config/app-version.ts`, `backend/pyproject.toml`, and `backend/src/config/settings.py`.
- Keep REST endpoints, `backend/src/mcp/tools.py`, `backend/src/mcp/discovery.py` (`/llms.txt`, `/gpt-openapi.json`), and `.agents/skills/finance-dashboard/SKILL.md` in parity.
- Keep `firebase.json` Cloud Run rewrites and `frontend/ngsw-config.json` `navigationUrls` exclusions aligned for `/api/**`, `/mcp`, `/llms.txt`, `/gpt-openapi.json`, `/.well-known/oauth-*`, and `/oauth/{authorize,register,token,revoke}`.
