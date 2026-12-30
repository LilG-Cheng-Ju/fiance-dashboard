# Auth & Admin Test Specification

- **Spec:** [auth_and_admin_spec.md](./auth_and_admin_spec.md)
- **Automated Test Suites:**
  - Backend: `backend/tests/test_auth_and_idor.py`, `backend/tests/test_appsec.py`, `backend/tests/test_mcp_and_tokens.py`, `backend/tests/test_oauth.py`
  - Frontend: `frontend/src/app/core/guards/auth.guard.spec.ts`, `frontend/src/app/core/guards/admin.guard.spec.ts`, `frontend/src/app/core/interceptors/auth.interceptor.spec.ts`, `frontend/src/app/core/services/auth.service.spec.ts`, `frontend/src/app/core/services/theme.service.spec.ts`, `frontend/src/app/core/store/auth.store.spec.ts`, `frontend/src/app/core/store/settings.store.spec.ts`, `frontend/src/app/core/store/store-concurrency.spec.ts`, `frontend/src/app/core/utils/return-url.utils.spec.ts`, `frontend/src/app/pages/login/login.spec.ts`, `frontend/src/app/pages/user-management/user-management.spec.ts`, `frontend/src/app/components/modals/settings-modal.spec.ts`, `frontend/src/app/components/modals/friend-code-prompt.spec.ts`, `frontend/src/app/components/widgets/user-menu.spec.ts`

## 1. Happy Path

- **`T-01` (`R-01`, `R-06`, `R-07`) — Valid Firebase ID token provisions user with allowlist role precedence** `[COVERED]` (`backend/tests/test_auth_and_idor.py`, `backend/tests/test_appsec.py`)
  - **Given:** A valid Firebase token for an email listed in both `OWNER_EMAILS` and `ADMIN_EMAILS` (or a standard user email).
  - **When:** Calling `GET /api/users/me` or `GET /api/assets/`.
  - **Then:** User row is provisioned with `OWNER` taking precedence over `ADMIN` (or `USER` otherwise) and returns `200`.

- **`T-02` (`R-09`, `R-10`) — `OWNER`/`ADMIN` update roles/status (excluded from `/gpt-openapi.json`) and `OWNER` deletes a non-self user with full FK cleanup** `[COVERED]` (`backend/tests/test_appsec.py`, `backend/tests/test_oauth.py`, `backend/tests/test_mcp_and_tokens.py`)
  - **Given:** An authenticated `OWNER`/`ADMIN` and target users owning assets, transactions, snapshots, PATs, OAuth grants, and a redeemed `FriendCode`.
  - **When:** Calling `PATCH /api/users/{uid}/role`, `PATCH /api/users/{uid}/status` (`is_active=False/True`), `GET /gpt-openapi.json`, and `DELETE /api/users/{uid}`.
  - **Then:** Role and status update (`200`, returning `is_active` across `/me` and `/api/users`), `/gpt-openapi.json` excludes `/api/users/{uid}/status` and prunes `UserStatusUpdate`, and deletion returns `204` with full FK/OAuth cleanup.

- **`T-03` (`R-11`) — Standard `USER` redeems an unused friend code and upgrades to `FRIEND`** `[MISSING TEST]`
  - **Given:** An active `USER` with an interactive Firebase session and an unused `FriendCode`.
  - **When:** Calling `POST /api/friend-codes/redeem` with the valid code.
  - **Then:** Returns `200 UserRead` with `role == "FRIEND"`, marks `FriendCode.is_used = True`, and records `used_by_uid` and `used_at`.

- **`T-04` (`R-12`) — Admin generates and lists friend codes** `[MISSING TEST]`
  - **Given:** An authenticated `ADMIN` or `OWNER`.
  - **When:** Calling `POST /api/admin/friend-codes` with `{"count": 3}` followed by `GET /api/admin/friend-codes`.
  - **Then:** Returns `201` with 3 unique `G-FRIEND-*` codes, and listing returns them ordered by `created_at DESC`.

- **`T-05` (`R-04`) — Interactive user marks friend-code prompt as seen** `[MISSING TEST]`
  - **Given:** An authenticated human `USER` with `has_seen_friend_code_prompt = False`.
  - **When:** Calling `POST /api/users/me/mark-prompt-seen`.
  - **Then:** Returns `200 UserRead` with `has_seen_friend_code_prompt = True`.

- **`T-06` (`R-13`, `R-14`) — Frontend login, `returnUrl` redirect, settings persistence, and 3-way theme sync** `[COVERED]` (`frontend/src/app/pages/login/login.spec.ts`, `auth.store.spec.ts`, `settings-modal.spec.ts`, `settings.store.spec.ts`, `theme.service.spec.ts`, `user-menu.spec.ts`)
  - **Given:** A user signing in on `/login`, toggling theme (`light`/`dark`/`system`), and updating `marketConvention` in `SettingsModalComponent`.
  - **When:** Auth completes with a safe `returnUrl`, or theme/settings controls are toggled.
  - **Then:** Navigates to safe `returnUrl`, persists `growpilot.theme` / `app_settings`, syncs `dataset['theme']` / `dataset['market']` / `<meta name="theme-color">`, and migrates legacy `app_settings.theme`.

- **`T-07` (`R-09`) — Admin User Management UI pagination, filtering, active/deactivated badges, confirm-gated mutations, and `ToastService` error feedback** `[COVERED]` (`frontend/src/app/pages/user-management/user-management.spec.ts`, `store-concurrency.spec.ts`)
  - **Given:** `UserManagementComponent` loaded by `OWNER` or `ADMIN` with active and deactivated users.
  - **When:** Loading >200 users, filtering by search/role, confirming or cancelling role change / deactivate / reactivate / delete via `ConfirmDialogService`, or encountering mutation API failures.
  - **Then:** Fetches 200-item batches sequentially, renders `啟用中` / `已停用` status badges, enforces `OWNER` vs `ADMIN` and self-protection rules (`canEdit` / `canToggleStatus`), only invokes API mutations after modal confirmation, and surfaces failures via `ToastService` without corrupting state.

## 2. Edge Cases & Boundaries

- **`T-08` (`R-08`) — Login timestamp throttled to 300s and `GET /api/users` safe sort/limit bounds** `[COVERED]` (`backend/tests/test_appsec.py`)
  - **Given:** Repeated logins within `300s` and `GET /api/users` with an unknown `sort_by` or `limit=201`.
  - **When:** Calling `record_login` twice within `300s` and calling `GET /api/users`.
  - **Then:** `last_login_at` is not rewritten within `300s`; unknown `sort_by` falls back to `created_at`; `limit > 200` returns `422`.

- **`T-09` (`R-11`) — `PAID` user cannot downgrade via friend-code redemption; invalid/wrong-case/used/concurrent codes rejected** `[COVERED]` (`backend/tests/test_appsec.py` — `PAID` guard only; invalid/wrong-case `404` / already-used `400` / concurrent race `[MISSING TEST]`)
  - **Given:** A `PAID` user attempting to redeem a valid code, or a `USER` redeeming a nonexistent, lowercase, already-used, or raced code.
  - **When:** Calling `POST /api/friend-codes/redeem`.
  - **Then:** `PAID` user receives `400` and keeps `PAID`; nonexistent or wrong-case code returns `404`; already-used or concurrent loser returns `400` with atomic DB update preventing double-claim.

- **`T-10` (`R-12`) — Friend code batch count outside `1..20` rejected** `[MISSING TEST]`
  - **Given:** An authenticated `ADMIN`.
  - **When:** Calling `POST /api/admin/friend-codes` with `count=0` or `count=21`.
  - **Then:** Rejected with `422` (or `400` at service layer) and zero codes created.

- **`T-11` (`R-13`) — `returnUrl` sanitization blocks open redirects, control chars, oversized URLs, and `/login` loops** `[COVERED]` (`frontend/src/app/core/utils/return-url.utils.spec.ts`, `auth.guard.spec.ts`, `friend-code-prompt.spec.ts`)
  - **Given:** Unsafe URLs (`https://evil.com`, `//evil.com`, `/\evil`, `/login`, control chars, `>2048` chars) vs safe `/oauth/consent?request_id=abc`.
  - **When:** Evaluated by `isSafeReturnUrl` / `loginGuard` / `AuthStore` / `FriendCodePromptComponent`.
  - **Then:** Unsafe URLs are rejected and fall back to `/dashboard`; safe `/oauth/consent?...` is preserved.

- **`T-12` (`R-09`) — `adminGuard` waits for `AuthStore.initialized()` on hard reload and redirects non-admins** `[COVERED]` (`frontend/src/app/core/guards/admin.guard.spec.ts`)
  - **Given:** Direct navigation to `/admin/users` either after initialization or before `/api/users/me` finishes loading.
  - **When:** `adminGuard` activates.
  - **Then:** Immediately allows `ADMIN`/`OWNER` or redirects non-admins when initialized; on hard reload waits until `authStore.initialized()` becomes `true` before allowing `ADMIN`/`OWNER` or redirecting non-admins/unauthenticated callers to `/dashboard`.

## 3. Failure Modes & Security

- **`T-13` (`R-01`, `R-02`) — Unauthenticated, invalid Firebase, non-ASCII, `fd_ort_*`, and unknown `fd_*` tokens rejected fail-closed** `[COVERED]` (`backend/tests/test_auth_and_idor.py`, `backend/tests/test_appsec.py`, `backend/tests/test_oauth.py`)
  - **Given:** Missing Authorization header, invalid Firebase token, non-ASCII bearer string, `fd_ort_*` refresh token, or unknown `fd_*` token.
  - **When:** Requesting protected `/api/*` endpoints.
  - **Then:** Rejected with `401` (never `500`, never falling through `fd_*` to Firebase).

- **`T-14` (`R-02`) — `DEV_USER_ID` bypass rejected when `APP_ENV=PROD`** `[COVERED]` (`backend/tests/test_auth_and_idor.py`)
  - **Given:** `APP_ENV="PROD"` with `DEV_USER_ID="dev-local-user"` configured.
  - **When:** Sending `Authorization: Bearer dev-local-user`.
  - **Then:** `DEV` bypass is skipped and request fails with `401` via Firebase verification without provisioning a user.

- **`T-15` (`R-03`, `R-10`) — Inactive user rejected across all 4 auth methods (`FIREBASE`, `PAT`, `DEV`, `OAUTH`), and HTTP deactivation atomically revokes both OAuth grants and active PATs (no resurrection on reactivation)** `[COVERED]` (`backend/tests/test_auth_and_idor.py`, `backend/tests/test_appsec.py`: `test_admin_user_status_rbac_and_self_protection_guards`, `backend/tests/test_oauth.py`: `test_user_deactivation_revokes_oauth_and_pats_preventing_reactivation_reuse`)
  - **Given:** A `User` with `is_active = False`, or an active user with OAuth grants (`fd_oat_*`/`fd_ort_*`) and active PATs (`fd_pat_*`) transitioned `True -> False` (and later `False -> True`) via `PATCH /api/users/{uid}/status` / `UserService.update_user`.
  - **When:** Authenticating via Firebase, PAT, DEV, or direct unrevoked OAuth while inactive, and retrying previously issued OAuth tokens / PATs after deactivation and subsequent reactivation.
  - **Then:** Direct inactive auth across all 4 methods returns `403` (`"User account is inactive"`), and HTTP deactivation atomically revokes both OAuth grants (`revoke_all_user_grants_sync`) and all active PATs (`ApiToken.revoked_at = utcnow()`) so prior `fd_pat_*` / `fd_oat_*` / `fd_ort_*` tokens return `401` both while inactive and after reactivation.

- **`T-16` (`R-04`) — PAT and OAuth tokens blocked from all human-only and admin endpoints; scope enforcement enforced** `[COVERED]` (`backend/tests/test_appsec.py`, `backend/tests/test_mcp_and_tokens.py`, `backend/tests/test_oauth.py`)
  - **Given:** An `OWNER`-owned PAT or OAuth access token.
  - **When:** Calling `/api/users`, `PATCH /api/users/{uid}/role`, `PATCH /api/users/{uid}/status`, `DELETE /api/users/{uid}`, `/api/users/me/mark-prompt-seen`, `/api/friend-codes/redeem`, `/api/admin/friend-codes`, or a financial route lacking its required scope.
  - **Then:** All return `403`.

- **`T-17` (`R-05`, `R-06`, `R-09`) — Anti-IDOR isolation, email-collision `409`, and admin escalation / self-mutation prevention (`role`, `status`, `delete`)** `[COVERED]` (`backend/tests/test_auth_and_idor.py`, `backend/tests/test_appsec.py`)
  - **Given:** Cross-user resource IDs, a new `uid` claiming an existing user's email, an `ADMIN` attempting to assign/modify `ADMIN`/`OWNER` role or status or change own role/status, `OWNER` attempting self-status/self-delete, or unknown `uid` on `PATCH /api/users/{uid}/status`.
  - **When:** Invoking the respective endpoints.
  - **Then:** Cross-user and unknown `uid` return `404`; email collision returns `409`; `ADMIN` escalation on `ADMIN`/`OWNER` returns `403`; self-role-change, self-status-change, and self-delete return `400`.

- **`T-18` (`R-13`) — `authInterceptor` attaches Bearer tokens only to trusted private `/api/*` origins** `[COVERED]` (`frontend/src/app/core/interceptors/auth.interceptor.spec.ts`)
  - **Given:** Requests to trusted `/api/assets/`, public `/api/market/stock/AAPL`, cross-origin URLs, or requests with an explicit `Authorization` header.
  - **When:** Processed by `authInterceptor`.
  - **Then:** Attaches Firebase Bearer token only to trusted non-market `/api/*` requests without overwriting explicit `Authorization` headers.
