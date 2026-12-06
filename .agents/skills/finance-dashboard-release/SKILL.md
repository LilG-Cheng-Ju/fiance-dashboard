---
name: finance-dashboard-release
description: >-
  Runbook for bumping Finance Dashboard versions and cutting releases. Use whenever
  updating the app version, shipping new APIs or MCP tools, updating release notes,
  syncing CHANGELOG.md and frontend generated metadata, or syncing skills.
---

# Finance Dashboard Release & Version-Bump Checklist

Follow this checklist whenever bumping the Finance Dashboard version (e.g. `2.0.0` -> `2.1.0`).

## 1. Sync Version Strings Across the Monorepo

Update all version declarations to the target version (`X.Y.Z` or `X.Y.Z-beta` in app metadata, `X.Y.Z` semver in Python packaging):

- `frontend/src/app/core/config/app-version.ts` (`APP_VERSION`)
- `frontend/package.json` (`"version"`) and `frontend/package-lock.json`
- `backend/src/config/settings.py` (`app_version`)
- `backend/pyproject.toml` (`version`) -> run `uv sync --extra dev` inside `backend/`

## 2. Update User-Facing Release Notes (Single Source of Truth)

- Prepend a new entry to root `releases.json` (`version`, `date`, bilingual `title` and `changes` for `zh-TW` and `en`).
- Keep notes user-focused, concise, and free of internal implementation jargon.
- Run `node scripts/sync-releases.mjs` from the repo root to regenerate:
  - Root `CHANGELOG.md`
  - `frontend/src/app/core/config/release-notes.generated.ts`
  - `frontend/src/app/core/config/latest-release.generated.ts`
  - `frontend/ngsw-config.json` (`appData`)
- Verify release metadata and version alignment:
  ```bash
  node scripts/sync-releases.mjs --check
  ```

## 3. Sync MCP, `/llms.txt`, and Agent Skills

If the release adds or updates REST endpoints, schemas, accounting rules, or MCP tools:

1. Update tool registrations in `backend/src/mcp/tools.py` and the public guide in `backend/src/mcp/discovery.py`.
2. Update `.agents/skills/finance-dashboard/SKILL.md` with new tools, parameters, or conventions.
3. Mirror `.agents/skills/finance-dashboard/SKILL.md` to personal skill directories only when explicitly requested by the user.

## 4. Run Full Verification Before Committing

- Release consistency: `node scripts/sync-releases.mjs --check`
- Backend (`backend/`):
  - `uv run ruff check .`
  - `uv run mypy src main.py tests`
  - `uv run pytest -v`
  - Alembic round-trip on a temporary SQLite DB (`upgrade head`, `downgrade base`, `upgrade head`, `alembic check`)
- Frontend (`frontend/`):
  - `npm run lint`
  - `npx ng test --watch=false`
  - `npm run build`

## 5. Commit, Push, and Tag Discipline

- Use Conventional Commits in English with the version in the summary, e.g. `feat: release remote MCP and personal API tokens (v2.0.0)`.
- Never stage `.env`, `*.db`, `.venv/`, `dist/`, or `node_modules/`.
- Only create git tags (`git tag vX.Y.Z`) or push to `origin` when explicitly requested. Pushing a `v*` tag triggers `release.yml`, `deploy-web.yml` (Firebase Hosting), and Cloud Run's native Cloud Build continuous deployment trigger — see `docs/DEPLOY.md` for one-time setup.
