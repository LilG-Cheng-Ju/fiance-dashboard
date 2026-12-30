# MCP, OAuth 2.1 & Ops Test Specification

- **Spec:** [mcp_and_ops_spec.md](./mcp_and_ops_spec.md)
- **Automated Test Suites:**
  - Backend: `backend/tests/test_oauth.py`, `backend/tests/test_mcp_and_tokens.py`, `backend/tests/test_appsec.py`, `backend/tests/test_logging_and_discovery.py`
  - Frontend: `frontend/src/app/core/guards/auth.guard.spec.ts`, `frontend/src/app/pages/oauth-consent/oauth-consent.spec.ts`, `frontend/src/app/components/modals/oauth-grants-panel.spec.ts`, `frontend/src/app/components/modals/pat-management-modal.spec.ts`, `frontend/src/app/core/utils/oauth-redirect.utils.spec.ts`, `frontend/src/app/core/utils/oauth-scopes.utils.spec.ts`

## 1. Happy Path

- **`T-01` (`R-01`, `R-03`, `R-04`) — Full OAuth 2.1 DCR + PKCE `S256` + consent + token exchange + MCP call + refresh rotation + RFC 7009 revoke** `[COVERED]` (`backend/tests/test_oauth.py`)
  - **Given:** Configured `PUBLIC_BASE_URL` and `FRONTEND_BASE_URL`.
  - **When:** Discovering `/.well-known/*`, registering a DCR client (`fd_cid_`), authorizing with `S256`, previewing & approving consent, exchanging code for `fd_oat_*`/`fd_ort_*`, calling `/mcp`, rotating refresh token, and revoking via `/oauth/revoke`.
  - **Then:** All RFC 9728/8414/7591/9207/7009 contracts hold, `serverInfo.icons` are present, rotated tokens work, and revoked tokens are rejected.

- **`T-02` (`R-04`) — Admin static confidential OAuth client creation (`fd_ocs_*`), token exchange, and deactivation cascade** `[COVERED]` (`backend/tests/test_oauth.py` covers `client_secret_post`; `client_secret_basic` HTTP Basic auth `[MISSING TEST]`)
  - **Given:** An authenticated `ADMIN` creating a static confidential client.
  - **When:** Exchanging a code with client credentials and later deleting the client via `DELETE /api/admin/oauth/clients/{id}`.
  - **Then:** `201` returns plaintext `fd_ocs_*` once; deletion returns `204`, deactivates the client, and revokes issued grants/tokens.

- **`T-03` (`R-06`) — PAT CRUD lifecycle, list redaction, 300s `last_used_at` throttling, and revocation** `[COVERED]` (`backend/tests/test_mcp_and_tokens.py`)
  - **Given:** An authenticated human user.
  - **When:** Creating a PAT (`POST /api/tokens`), listing (`GET /api/tokens`), calling APIs twice within `300s`, and revoking (`DELETE /api/tokens/{id}`).
  - **Then:** `201` returns `fd_pat_*` once; list omits `token_hash`/`plaintext_token`; `last_used_at` throttles at `300s`; revoked token returns `401`.

- **`T-04` (`R-07`, `R-08`) — Remote MCP `initialize`, `notifications/initialized`, `tools/list` (13 tools + annotations), and all CRUD/market/snapshot/profile tools** `[COVERED]` (`backend/tests/test_mcp_and_tokens.py`)
  - **Given:** A valid PAT or OAuth Bearer token with required scopes.
  - **When:** Invoking `POST /mcp` lifecycle methods and all 13 registered tools (including ephemeral fallback without lifespan).
  - **Then:** All 13 tools match annotations and schemas, execute with isolated thread sessions, and release auth DB sessions before dispatch/market calls.

- **`T-05` (`R-09`, `R-12`) — Public `/llms.txt`, pruned `/gpt-openapi.json` (active in `PROD`, `<=30` ops, `PUBLIC_BASE_URL` preference), `/healthz`, `/readyz`, and 4 brand icons** `[COVERED]` (`backend/tests/test_oauth.py`, `backend/tests/test_mcp_and_tokens.py`, `backend/tests/test_appsec.py`, `backend/tests/test_logging_and_discovery.py`: `test_gpt_openapi_and_llms_discovery_endpoints`, `test_discovery_endpoints_prefer_configured_public_base_url`)
  - **Given:** Application running in `PROD` mode (with and without configured `PUBLIC_BASE_URL`).
  - **When:** Requesting `/llms.txt`, `/gpt-openapi.json`, `/healthz`, `/readyz`, and `/favicon.{ico,svg}` / `/icon-192.png` / `/apple-touch-icon.png`.
  - **Then:** `/gpt-openapi.json` (via `build_pruned_openapi_schema`) excludes admin/auth/cron routes and unreferenced schemas and prefers `PUBLIC_BASE_URL` when set; `/healthz` omits `env` in `PROD`; `/readyz` returns `200`; icons serve with expected MIME and `max-age=86400`.

- **`T-06` (`R-05`, `R-06`) — Frontend `/oauth/consent`, `OAuthGrantsPanelComponent`, and `PatManagementModalComponent` happy paths** `[COVERED]` (`oauth-consent.spec.ts`, `oauth-grants-panel.spec.ts`, `pat-management-modal.spec.ts`, `oauth-scopes.utils.spec.ts`)
  - **Given:** Live-verified consent session and AI Connections modal.
  - **When:** Toggling scopes, approving/denying consent, revoking a grant via `ConfirmDialogService`, or creating/revoking a PAT (preventing native form reload).
  - **Then:** Renders XSS-safe metadata, dynamic warning, 4 platform guides, readonly/full PAT presets, and executes confirm-gated revocations.

## 2. Edge Cases & Boundaries

- **`T-07` (`R-03`, `R-04`) — OAuth consent zero-scope rejection (`400`), ticket replay (`410`), unknown ticket (`404`), and PKCE `plain` / wrong verifier rejection** `[COVERED]` (`backend/tests/test_oauth.py`)
  - **Given:** Active consent ticket and PKCE `S256` flow.
  - **When:** Approving `[]` scopes, re-submitting a consumed ticket, passing `code_challenge_method=plain`, or presenting a mismatched `code_verifier`.
  - **Then:** Returns `400`, `410`, `400`, and `400` respectively with zero tokens minted.

- **`T-08` (`R-03`) — RFC 8707 `resource` mismatch (`invalid_target`) and RFC 6749 §6 refresh scope downscoping end-to-end in host app** `[MISSING TEST]`
  - **Given:** OAuth authorize/token requests with a mismatched `resource` URI, or a refresh request narrowing scopes.
  - **When:** Calling `/oauth/authorize` and `/oauth/token` against `fiance-dashboard`.
  - **Then:** Mismatched `resource` fails with `invalid_target`; refresh issues downscoped access token while preserving `grant.scopes`.

- **`T-09` (`R-06`) — PAT 20-active-token cap (`400`) excludes expired PATs while keeping them listable/revocable, expired PAT rejection (`401`), and `UserService.delete_user` PAT/OAuth cleanup** `[COVERED]` (`backend/tests/test_mcp_and_tokens.py`, `backend/tests/test_oauth.py`)
  - **Given:** A user with 20 unrevoked PATs (including 1 expired PAT), 20 active non-expired PATs (never-expiring + future-expiring), an expired PAT, or a deleted user holding PATs and OAuth records.
  - **When:** Creating a new PAT while an expired unrevoked PAT exists, attempting a 21st active PAT, listing/revoking an expired PAT, authenticating with an expired PAT, or deleting the user.
  - **Then:** Expired unrevoked PATs do not consume the 20-token quota (`201` succeeds up to 20 active, 21st active returns `400`), remain listed by `GET /api/tokens` and revocable via `DELETE /api/tokens/{id}` (`204`), expired PAT auth returns `401`, and user deletion cleans all PAT and OAuth rows and nulls `oauth_clients.created_by_user_id`.

- **`T-10` (`R-07`, `R-08`) — Parallel MCP tool calls (4 threads) use isolated sessions, and `serverInfo.icons` omitted when `PUBLIC_BASE_URL` unset** `[COVERED]` (`backend/tests/test_mcp_and_tokens.py`, `backend/tests/test_oauth.py`)
  - **Given:** 4 concurrent MCP requests and a `DEV` instance with `PUBLIC_BASE_URL=None`.
  - **When:** Dispatching parallel tools and calling `initialize`.
  - **Then:** All 4 succeed without SQLAlchemy session corruption; `serverInfo.icons` is omitted when `PUBLIC_BASE_URL` is unset.

- **`T-11` (`R-06`) — Frontend `PatManagementModalComponent` expired PAT badge & revocation, expiry selector (`30`/`90`/`365d`), keyboard roving tabindex, and `OAuthConsentPageComponent` submit error transitions** `[COVERED]` (`pat-management-modal.spec.ts` covers expired PAT badge/revocation, `30`/`90`/`365d` expiry payloads, and platform-tab roving tabindex; `OAuthConsentPageComponent` submit error transitions `[MISSING TEST]`)
  - **Given:** Unrevoked expired (UTC and naive ISO), future-expiring, and never-expiring PATs; user selecting 30/90/365-day PAT expiry; navigating platform tabs with Arrow/Home/End keys; or encountering `400`/`410`/network errors on `submitDecision`.
  - **Then:** Renders `已過期` badge and expired date only on expired PATs while keeping confirm-gated revocation working, sends accurate future ISO UTC `expires_at`, updates `aria-selected` and moves DOM focus to the target tab, and surfaces inline/terminal error states without unhandled rejections.

## 3. Failure Modes & Security

- **`T-12` (`R-02`, `R-07`) — Fail-closed `PROD` origin validation (`validate_http_origin` / `resolve_public_origin`): `503` on unset `PUBLIC_BASE_URL`, no `Host` header leak on `/mcp` `401` (`build_bearer_challenge` with/without token), DEV `X-Forwarded-Proto` fallback, and non-HTTPS rejection** `[COVERED]` (`backend/tests/test_oauth.py`: `test_settings_origin_validation_and_fail_closed_prod_oauth`)
  - **Given:** `APP_ENV=PROD` with `PUBLIC_BASE_URL=None` or `http://` non-loopback `PUBLIC_BASE_URL`/`FRONTEND_BASE_URL`, and `APP_ENV=DEV` with `X-Forwarded-Proto`.
  - **When:** Initializing `Settings`, calling `/.well-known/*`, or calling `/mcp` unauthenticated (with and without an invalid bearer token) with a spoofed `Host` header.
  - **Then:** Non-HTTPS rejected by `Settings`; `/.well-known/*` returns `503`; `/mcp` `401` omits `resource_metadata` (keeping `error="invalid_token"` when a token is presented) and never leaks `Host`; `DEV` falls back to `X-Forwarded-Proto` + request host.

- **`T-13` (`R-03`) — Refresh-token reuse detection revokes entire OAuth grant and all its tokens** `[COVERED]` (`backend/tests/test_oauth.py`)
  - **Given:** A rotated refresh token (`rt_1 -> rt_2`).
  - **When:** Replaying `rt_1` at `POST /oauth/token`.
  - **Then:** Request fails (`400`/`401`) and both `rt_2` and active access tokens under the grant are immediately revoked.

- **`T-14` (`R-04`, `R-08`) — 5-scope isolation across REST & MCP (`-32003`), human-only 17-route matrix, and non-PAT/OAT `fd_*` prefix rejection** `[COVERED]` (`backend/tests/test_oauth.py`, `backend/tests/test_mcp_and_tokens.py`)
  - **Given:** Single-scope OAuth/PAT tokens, `fd_ort_`/`fd_ocd_`/`fd_ocs_`/`fd_cid_`/`fd_unknown_` bearers, and cross-user grant/PAT IDs.
  - **When:** Calling out-of-scope REST/MCP operations, human-only routes, or another user's grant/PAT.
  - **Then:** Out-of-scope returns `403` (REST) / `-32003` (MCP); human-only returns `403`; invalid `fd_*` returns `401` without touching Firebase; cross-user returns `404`.

- **`T-15` (`R-10`, `R-11`, `R-12`) — `PublicOAuthCorsMiddleware` path/header boundaries, `EdgeSecurityMiddleware` headers/CSP/`500` masking, `PROD` Swagger `404`, `TRUSTED_PROXY_HOPS=1`, and `SecretRedactionFilter` / `configure_logging` (messages & `exc_info` tracebacks)** `[COVERED]` (`backend/tests/test_oauth.py`, `backend/tests/test_appsec.py`, `backend/tests/test_logging_and_discovery.py`: `test_redact_secrets_masks_all_prefixes_bearer_and_query_tokens`, `test_secret_redaction_filter_masks_messages_and_exc_info_tracebacks`, `test_configure_logging_redacts_messages_and_tracebacks_in_json_and_dev_modes`)
  - **Given:** Foreign CORS origins on `/mcp` vs `/api/assets/`, disallowed CORS preflight headers, `PROD` `/docs`/`/openapi.json`, unhandled `500`, `TRUSTED_PROXY_HOPS=1`, and logs/exception tracebacks containing `Bearer`, `fd_*`, or `?token=` secrets in JSON and dev modes.
  - **When:** Issuing requests and emitting log records (including `exc_info` tracebacks).
  - **Then:** Public OAuth/MCP paths return `*` without credentials and reject unknown headers (`400`); protected `/api/*` rejects foreign origins; `PROD` Swagger returns `404`; `500` returns masked `{detail, request_id}`; logs and tracebacks redact secrets across both JSON and dev formatters.

- **`T-16` (`R-11`, `R-12`) — `/readyz` `503` on DB failure and `429` enforcement on OAuth/PAT write rate-limit buckets** `[MISSING TEST]`
  - **Given:** Simulated DB outage on `GET /readyz`, or >10/min `POST /oauth/register`, >30/min `POST /oauth/token`, or >20/min `POST /api/tokens` in `PROD`.
  - **When:** Issuing requests against `fiance-dashboard`.
  - **Then:** `/readyz` returns `503`; rate-limited OAuth/PAT endpoints return `429` with `Retry-After`.

- **`T-17` (`R-05`) — Frontend `oauthConsentGuard` offline/401/403 fail-closed behavior and `isSafeOAuthRedirectUrl` XSS/mismatch blocking** `[COVERED]` (`auth.guard.spec.ts`, `oauth-consent.spec.ts`, `oauth-redirect.utils.spec.ts`)
  - **Given:** Offline browser, missing fresh token, `401`/`403` from `getMeLive`, or malicious `redirect_to` (`javascript:`, wrong host/path, missing `code`/`error`, fragment, userinfo).
  - **When:** Activating `/oauth/consent` or submitting consent decision.
  - **Then:** Offline/`401` redirects to `/login?reauth=1`; `403` renders forbidden view without loop; malicious `redirect_to` is blocked before navigation.
