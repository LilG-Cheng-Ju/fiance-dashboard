# Frontend (`frontend/`) Agent Guide

## Scope & Architecture
- Angular 22 standalone SPA/PWA with `provideZonelessChangeDetection()`, `@ngrx/signals` (`signalStore`), `@angular/cdk`, `echarts` (`ngx-echarts`), and Firebase Auth (`firebase` v12).
- Folder Map (`src/app/`):
  - `pages/`: Route views (`dashboard`, `login`, `oauth-consent`, `user-management`).
  - `components/`: Reusable `cards/`, `forms/`, `lists/`, `modals/`, and `widgets/`.
  - `core/store/`: NgRx SignalStores (`auth`, `asset` + `asset/*.feature.ts`, `transaction`, `market`, `exchange-rate`, `snapshot`, `settings`, `widget`, plus component-scoped `user-management`, `friend-code-admin`).
  - `core/services/`, `core/guards/`, `core/interceptors/`, `core/models/`, `core/utils/`, `core/config/`.

## Project-Specific Conventions & Gotchas
- **Design System Gate (`../DESIGN.md`)**: Consume CSS Custom Properties from `src/styles/_tokens.scss` only (no hardcoded hex/rgb). Enforce `font-variant-numeric: tabular-nums` on all numbers/dates/rates, cap font-weight at `600` (never `700`/`bold`), use sans-serif UI typography (`--font-mono` only for tickers/codes/dates/tokens), and preserve light/dark sibling tokens + `public/theme-init.js` Zero-FOUC boot.
- **Zoneless & Concurrency**: Use Signals (`signal`, `computed`, `input`, `output`) and `ChangeDetectionStrategy.OnPush`. Guard async store loads with sequence tokens (`loadSeq`) to drop stale responses.
- **Fail-Closed FX & OAuth Security**: Never default missing FX rates to `1.0`—propagate `fxUnavailable` (`baseMarketValue = null`) so net worth excludes unpriced foreign assets. Keep `oauthConsentGuard` strictly live-verified (`getMeLive`), validate `returnUrl` via `return-url.utils.ts`, and validate OAuth callbacks via `oauth-redirect.utils.ts`.
- **Auth Interceptor Boundaries**: `authInterceptor` attaches Bearer tokens only to `TRUSTED_API_ORIGINS` `/api/*` paths, skips public `/api/market/stock/*` and `/api/market/rate`, and preserves explicit `Authorization` headers (used by `getMeLive`).
- **Generated Release Metadata**: Never hand-edit `src/app/core/config/release-notes.generated.ts`, `latest-release.generated.ts`, or `ngsw-config.json` `appData`; run `node scripts/sync-releases.mjs` from repo root.

## Commands (run from `frontend/`)
- Install: `npm ci --no-audit --no-fund`
- Lint: `npm run lint`
- Strict Type-check: `npx tsc -p tsconfig.app.json --noEmit && npx tsc -p tsconfig.spec.json --noEmit`
- Unit Tests (Vitest via Angular CLI): `npx ng test --watch=false`
- Production Build: `npm run build`
