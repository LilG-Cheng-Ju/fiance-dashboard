# Auth & Admin Specification

- **Status:** `Draft (Reverse-Engineered As-Is)`
- **Test Spec:** [auth_and_admin_test.md](./auth_and_admin_test.md)
- **Last Updated:** `2026-12-29`

## 1. Goal & Scope
- **Goal:** Authenticate interactive users and automated clients via a fail-closed Bearer resolution chain, enforce RBAC and anti-IDOR isolation, manage `User` and `FriendCode` lifecycles, and persist local user display preferences.
- **In Scope:**
  - Bearer authentication chain (`fd_pat_*` -> `fd_oat_*` -> reject other `fd_*` -> `DEV` bypass -> Firebase ID token), `is_active` enforcement, scope checks (`require_scope`), and interactive human isolation (`require_human_user`).
  - RBAC roles (`OWNER | ADMIN | FRIEND | PAID | USER`), email allowlist bootstrap (`OWNER_EMAILS`, `ADMIN_EMAILS`), role promotion/demotion guards, and self-protection rules.
  - `User` JIT provisioning, login throttling, admin listing, role updates, and cascading `OWNER` deletion.
  - `FriendCode` admin generation/listing and atomic single-use redemption (`USER -> FRIEND`).
  - Frontend `/login`, `/admin/users`, `authGuard`/`loginGuard`/`adminGuard`, `authInterceptor`, `returnUrl` sanitization, `FriendCodePromptComponent`, `UserMenuComponent`, and general preferences in `SettingsModalComponent` (`SettingsStore`, `ThemeService`).
- **Non-Goals (Out of Scope):**
  - OAuth 2.1 Authorization Server endpoints, `/oauth/consent`, `oauth-grants-panel`, PAT CRUD (`/api/tokens`), and AI Connections UI (see [mcp_and_ops_spec.md](../mcp_and_ops/mcp_and_ops_spec.md)).
  - Financial ledger math and asset CRUD (see [assets_and_ledger_spec.md](../assets_and_ledger/assets_and_ledger_spec.md)).

## 2. Business Rules & Invariants
- **R-01 (Bearer Resolution Priority & Prefix Isolation):** `require_auth_context` resolves Bearer tokens strictly in order: (1) `fd_pat_*` PAT via SHA-256 hash, (2) `fd_oat_*` OAuth access token via `OAuthService.verify_access_token`, (3) `fd_ort_*` immediately rejected with `401` (`"Refresh tokens cannot be used as bearer access tokens"`), (4) any other `fd_*` prefix immediately rejected with `401` (`"Invalid bearer token"`), (5) `DEV` bypass strictly when `APP_ENV == "DEV"` and `DEV_USER_ID` matches via UTF-8 `secrets.compare_digest`, (6) Firebase ID token via `firebase_admin.auth.verify_id_token` (`InvalidIdTokenError`/`ValueError` -> `401`; unexpected exceptions -> `500` `"Auth verification failed"`). Missing credentials return `401`.
- **R-02 (Fail-Closed Production Environment):** `Settings.app_env` defaults to `"PROD"` (blank values normalize to `"PROD"`). `DEV_USER_ID` is ignored whenever `APP_ENV != "DEV"`.
- **R-03 (Active Account Gate):** Every authentication method (`FIREBASE`, `PAT`, `OAUTH`, `DEV`) rejects `User.is_active == False` with `403` (`"User account is inactive"`).
- **R-04 (Human-vs-Agent Privilege Separation):** Interactive `FIREBASE` and `DEV` sessions receive all 5 financial scopes (`assets:read`, `assets:write`, `transactions:read`, `transactions:write`, `snapshots:read`). `PAT` and `OAUTH` sessions receive only their granted scopes intersected with `ALL_SCOPES`, fail `require_scope(scope)` with `403` when missing a scope, and are unconditionally rejected (`403`) by `require_human_user`, `require_admin_user`, and `require_owner_user`.
- **R-05 (Anti-IDOR Scoping):** All user-owned resources (`assets`, `transactions`, `snapshots`, `api_tokens`, `oauth_grants`) filter strictly by `auth_ctx.user.uid`; cross-user access returns `404`.
- **R-06 (JIT User Provisioning & Email Collision Protection):** First `FIREBASE`/`DEV` login creates a `User` row. If another `User` already holds the same `email` under a different `uid`, provisioning fails closed with `409 Conflict` (preventing PK overwrite / account takeover). Concurrent first-login races catch `IntegrityError` and return the existing `uid` row.
- **R-07 (Monotonic Allowlist Bootstrap):** On user creation and login, `OWNER_EMAILS` takes precedence over `ADMIN_EMAILS` (case-insensitive trimmed CSV). Subsequent logins only monotonically upgrade `user.role` when allowlist rank exceeds current rank (`OWNER=4 > ADMIN=3 > FRIEND=2 > PAID=1 > USER=0`); removing an email from env vars never auto-demotes.
- **R-08 (Login Timestamp Throttling):** `User.last_login_at` commits at most once every `300s` per user unless a monotonic role upgrade occurs.
- **R-09 (Admin Role-Mutation & Self-Protection Guards):** `PATCH /api/users/{uid}/role` evaluates guards in order: (1) changing own role returns `400`; (2) assigning `ADMIN` or `OWNER` requires `OWNER` (`403`, checked before target lookup); (3) unknown `uid` returns `404`; (4) modifying an existing `ADMIN` or `OWNER` requires `OWNER` (`403`). `DELETE /api/users/{uid}` requires `OWNER` (`403`), blocks self-deletion (`400`), and returns `404` if missing.
- **R-10 (Cascading User Deletion & Deactivation Cleanup):** `DELETE /api/users/{uid}` atomically deletes the user's `AssetSnapshot`s, nulls `FriendCode.used_by_uid` (preserving `is_used=True`), deletes `Transaction`s (by `user_id` or owned `asset_id`), deletes `Asset`s, deletes `ApiToken`s, cleans up OAuth records (`cleanup_user_oauth_records_sync`), and deletes `User`. Deactivating a user (`is_active: True -> False` in `UserService.update_user`) revokes all OAuth grants (`revoke_all_user_grants_sync`).
- **R-11 (Atomic Single-Use Friend Code Redemption):** `POST /api/friend-codes/redeem` requires `require_human_user`, enforces both IP and per-user `"friend-code-redeem"` rate limits (separate counter bucket from `auth_actions`, sharing the `20/min` default limit in `PROD`), trims whitespace without case folding (case-sensitive match), rejects non-`USER` roles with `400` (preventing `PAID`/`ADMIN`/`OWNER` downgrade), returns `404` for unknown codes, and atomically claims the code via conditional `UPDATE ... WHERE id=? AND is_used IS FALSE` (returning `400` if already used or race lost) before upgrading `user.role = FRIEND`.
- **R-12 (Admin Friend Code Generation Bounds):** `POST /api/admin/friend-codes` generates `1..20` unique `G-FRIEND-<8-HEX>` codes (`422`/`400` outside `1..20`), restricted to `require_admin_user`.
- **R-13 (Safe `returnUrl` & Trusted-Origin Token Attachment):** Frontend `returnUrl` values must be root-relative (leading `/`) paths `<= 2048` chars without `//`, `\`, or ASCII control characters, and their pathname must belong to `{"/oauth/consent", "/dashboard", "/admin/users"}`. `authInterceptor` attaches Firebase Bearer tokens only to `TRUSTED_API_ORIGINS` `/api/*` paths, omits `/api/market/stock/*` and `/api/market/rate`, and preserves explicit `Authorization` headers.
- **R-14 (Frontend Theme & Local Preferences Persistence):** `ThemeService` persists `light | dark | system` under `localStorage['growpilot.theme']` (migrating legacy `app_settings.theme`), updates `document.documentElement.dataset['theme']` and `<meta name="theme-color">`, and suppresses transition flashes via `.theme-switching`. `SettingsStore` persists `baseCurrency`, `showOriginalCurrency`, `privacyMode`, `theme`, `marketConvention` (`tw | us`, synced to `dataset['market']`), `autoFillExchangeRate`, `widgetsCollapsed`, and `trendChartCollapsed` under `localStorage['app_settings']`, sanitizing invalid stored `theme` and `marketConvention` values to defaults.

## 3. Data Model & API Contract
- **Storage / Schema (`backend/src/models.py`):**
  - `users`: `uid` (PK, indexed `String`), `email` (unique indexed nullable `String`), `role` (`Enum(UserRole)`, default `USER`), `is_active` (`Boolean`, default `True`), `created_at` / `updated_at` / `last_login_at` (`UTCDateTime`), `has_seen_friend_code_prompt` (`Boolean`, default `False`).
  - `friend_codes`: `id` (PK), `code` (unique indexed `String`), `is_used` (`Boolean`, default `False`), `used_by_uid` (FK `users.uid`, indexed nullable), `used_at` / `created_at` (`UTCDateTime`).
- **Interfaces / Endpoints:**
  | Endpoint / Method | Auth / Rate Limit | Input Contract | Success | Domain Errors |
  | :--- | :--- | :--- | :--- | :--- |
  | `GET /api/users/me` | `get_current_user` (any active `AuthMethod`) | None | `200 UserRead` | `401`, `403` (inactive), `409` (email collision), `500` (Firebase failure) |
  | `POST /api/users/me/mark-prompt-seen` | `require_human_user` | None | `200 UserRead` | `401`, `403` |
  | `GET /api/users` | `require_admin_user` | `skip>=0`, `limit 1..200`, `q?`, `role?`, `sort_by` (`created_at\|last_login_at\|email\|role`), `order` (`asc\|desc`) | `200 list[UserRead]` | `401`, `403`, `422` |
  | `PATCH /api/users/{uid}/role` | `require_admin_user` | `{ role: UserRole }` | `200 UserRead` | `400` (self), `401`, `403`, `404`, `422` |
  | `DELETE /api/users/{uid}` | `require_owner_user` | Path `uid` | `204 No Content` | `400` (self), `401`, `403`, `404` |
  | `POST /api/friend-codes/redeem` | `require_human_user` + IP & user `friend-code-redeem` | `{ code: str }` | `200 UserRead` | `400` (role != USER or used), `401`, `403`, `404`, `429`, `422` |
  | `GET /api/admin/friend-codes` | `require_admin_user` | None | `200 list[FriendCodeRead]` (`created_at DESC`) | `401`, `403` |
  | `POST /api/admin/friend-codes` | `require_admin_user` | `{ count: 1..20 }` (default `1`) | `201 list[FriendCodeRead]` | `400`, `401`, `403`, `422` |
- **State Transitions / Failure Paths:**
  - `AuthStore` resets `AssetStore`, `SnapshotStore`, and `TransactionStore` whenever Firebase auth resolves to `null` or `logout()` runs.
  - `loginGuard` bypasses auto-redirect to `/dashboard` when `?reauth=1` is present so the user stays on `/login` until explicit login completes.
  - `adminGuard` waits for `authStore.initialized()` before deciding access on hard reloads to `/admin/users`.

## 4. Key User Flows & UI States
- **Login (`/login`):** Toggle Sign-In / Sign-Up (email + password >= 6 chars + displayName on sign-up) or Google Sign-In popup; inline validation errors on blur/submit; server error banner; redirects to sanitized `returnUrl` (default `/dashboard`).
- **Friend Code Prompt:** Auto-opens on `/dashboard` once for `USER` accounts with `has_seen_friend_code_prompt=false`, or on demand from `UserMenuComponent` / free-tier gates; requires `>= 8` chars; shows 2s success feedback before closing; Skip calls `/api/users/me/mark-prompt-seen`.
- **Admin User & Friend Code Management (`/admin/users`):** Loads all users in 200-item batches, provides client-side search, role filter tabs, sorting, pagination (`20`/page), inline role `<select>` gated by `ConfirmDialogService`, `OWNER`-only delete button gated by danger `ConfirmDialogService`, and `FriendCodeManagementModalComponent` for listing/copying/generating codes.
- **Settings Modal (`SettingsModalComponent`) & User Menu (`UserMenuComponent`):** Base currency selector, 2-way market color convention switch (`tw`/`us`), show-original-currency toggle, auto-fill-FX toggle, 3-way theme segmented control (`light`/`dark`/`system`), and entry point to AI Connections modal. Visual styling follows [DESIGN.md](../../../DESIGN.md).

## 5. Existing Context & Constraints
- Firebase Admin SDK initializes lazily under a thread lock using `FIREBASE_CREDENTIALS_PATH`, fallback `backend/config/firebase-service-account.json`, or Application Default Credentials.
- `oauthConsentGuard` lives in `frontend/src/app/core/guards/auth.guard.ts` alongside `authGuard`/`loginGuard` but its full consent flow is specified in [mcp_and_ops_spec.md](../mcp_and_ops/mcp_and_ops_spec.md).

## 6. Open Questions (`[TBD]`)
- `[TBD]` **Frontend-only free-tier enforcement:** `FREE_USER_ASSET_LIMIT = 5` (`dashboard.ts`, counting all `assetStore.assets().length` including `ARCHIVED` assets) and locked `PREMIUM_ASSET_TYPES` (`CRYPTO`, `GOLD`, `PENDING`, `CREDIT_CARD` in `asset-type-picker.ts`) are enforced solely in Angular UI; backend `POST /api/assets/` and MCP tools allow `USER` accounts to create unlimited assets of any type. Decide whether to enforce server-side or keep UI-only.
- `[TBD]` **No admin API/UI to toggle `User.is_active`:** Backend enforces `is_active` across all auth methods and revokes OAuth grants on deactivation, yet no HTTP endpoint exposes `is_active` mutation and frontend `User` omits `is_active` (admin table computes activity badges solely from `last_login_at`/`created_at`).
- `[TBD]` **Admin role-edit dropdown & silent store errors:** `user-management.html` shows all 5 roles in `<select>` even to `ADMIN` users (triggering backend `403` if `ADMIN`/`OWNER` is selected), and `UserManagementStore` logs `console.error` without surfacing a toast/banner on role-update or delete failures.
- `[TBD]` **Admin filter tabs omit `OWNER` & server-side query params unused:** `user-management.html` lacks an `OWNER` filter tab; `UserManagementStore` fetches all users in 200-item pages rather than using `GET /api/users` server-side `q`/`role`/`sort_by`/`order`. Additionally, backend `sort_by="role"` weights `OWNER=1..USER=5` (inverted relative to `_ROLE_RANK` when `order=desc`).
- `[TBD]` **Nullable `User.email` vs non-null frontend assumptions:** Backend allows `User.email = None`, while frontend `User.email` is typed `string` and `user-management` calls `email.toLowerCase()` / `email.charAt(0)`.
- `[TBD]` **`SettingsStore` partial storage validation:** Only `theme` and `marketConvention` are validated on hydration from `localStorage['app_settings']`; the remaining 6 fields (`baseCurrency`, `showOriginalCurrency`, `privacyMode`, `autoFillExchangeRate`, `widgetsCollapsed`, `trendChartCollapsed`) are spread directly from `JSON.parse`.
- `[TBD]` **Mixed error language & batch creation UI:** `FriendCodeService.redeem_code` returns Traditional Chinese error `detail` strings whereas other auth/user errors are English, and `FriendCodeManagementModalComponent` hardcodes `count=1` despite backend supporting `1..20`.
