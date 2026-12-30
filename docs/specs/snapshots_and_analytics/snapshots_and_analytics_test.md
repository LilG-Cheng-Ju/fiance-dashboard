# Snapshots & Analytics Test Specification

- **Spec:** [snapshots_and_analytics_spec.md](./snapshots_and_analytics_spec.md)
- **Automated Test Suites:**
  - Backend: `backend/tests/test_snapshot_service.py`, `backend/tests/test_appsec.py`, `backend/tests/test_auth_and_idor.py`, `backend/tests/test_mcp_and_tokens.py`, `backend/tests/test_oauth.py`
  - Frontend: `frontend/src/app/core/utils/snapshot-chart.utils.spec.ts`, `frontend/src/app/core/utils/chart-tokens.utils.spec.ts`, `frontend/src/app/components/widgets/allocation-pie.spec.ts`, `frontend/src/app/components/widgets/trend-chart.spec.ts`, `frontend/src/app/components/cards/trend-card.spec.ts`, `frontend/src/app/components/cards/widget-collection.spec.ts`

## 1. Happy Path

- **`T-01` (`R-03`, `R-04`) — Daily snapshot computes TWD net worth, `AssetType` breakdown, excludes archived/excluded non-liabilities, and upserts idempotently** `[COVERED]` (`backend/tests/test_snapshot_service.py`)
  - **Given:** Active `CASH`, foreign `STOCK`, excluded `CREDIT_CARD`, excluded `CASH`, and `ARCHIVED` `STOCK`.
  - **When:** Calling `SnapshotService.create_daily_snapshot` twice for the same user and date.
  - **Then:** `total_net_worth` includes only `include_in_net_worth` active assets; `breakdown` retains excluded `CREDIT_CARD` and omits excluded `CASH` and `ARCHIVED` assets; second call updates the single `_user_date_uc` row in place.

- **`T-02` (`R-02`) — `GET /api/snapshots` filters inclusive `[start_date, end_date]` in ascending order with 365-day default** `[MISSING TEST]`
  - **Given:** An authenticated user (`snapshots:read`) with snapshots spanning >365 days.
  - **When:** Calling `GET /api/snapshots` with default params and with explicit `start_date` / `end_date`.
  - **Then:** Returns `200` with only in-range rows ordered `snapshot_date ASC`.

- **`T-03` (`R-01`, `R-02`, `R-05`) — `POST /api/snapshots/capture-all` defaults to yesterday (`UTC+8`), skips inactive users, and isolates per-user failures** `[COVERED]` (`backend/tests/test_appsec.py` covers `200` summary & no UID/traceback leak on error; default yesterday `UTC+8`, explicit `target_date`, and inactive-user skipping `[MISSING TEST]`)
  - **Given:** Active users A (valid), B (FX failure), and inactive user C with valid `X-Cron-Secret`.
  - **When:** Calling `POST /api/snapshots/capture-all`.
  - **Then:** Returns `200` with `total=2, succeeded=1, failed=1` (user C skipped), user A persisted, user B rolled back, and no UID/traceback leaked.

- **`T-04` (`R-06`, `R-07`) — Frontend trend chart utilities, `TrendChartComponent`, `TrendCardComponent`, `AllocationPieComponent`, and `WidgetCollectionComponent` render with theme tokens, canonical `TWD` snapshot lock, and privacy masking** `[COVERED]` (`snapshot-chart.utils.spec.ts`, `chart-tokens.utils.spec.ts`, `trend-chart.spec.ts`, `trend-card.spec.ts`, `allocation-pie.spec.ts`, `widget-collection.spec.ts`)
  - **Given:** Snapshot series, light/dark CSS tokens, non-`TWD` `SettingsStore.baseCurrency` (`USD`), and asset allocations with `privacyMode` toggled.
  - **When:** Rendering charts, switching `baseCurrency`, toggling accessible data tables, and switching theme.
  - **Then:** Smart ranges, 6-series cap, dual Y-axis for debt, canonical `TWD` snapshot formatting and explicit non-`TWD` notice badge (`歷史快照固定以 TWD 計價`), privacy masking (`****` / `'已隱藏'` / `'金額已隱藏'`), and reactive theme colors match spec.

## 2. Edge Cases & Boundaries

- **`T-05` (`R-02`) — Snapshot date defaults to explicit `Asia/Taipei` (`UTC+8`) across UTC midnight** `[COVERED]` (`backend/tests/test_snapshot_service.py`)
  - **Given:** Current UTC time is `17:00 UTC` (which is `01:00` next day in `UTC+8`).
  - **When:** Calling `app_today()` / `create_daily_snapshot` without `snapshot_date`.
  - **Then:** Persists `snapshot_date` as the `UTC+8` next calendar day.

- **`T-06` (`R-04`) — Decimal aggregation avoids float drift and serializes JSON-safe breakdown floats** `[COVERED]` (`backend/tests/test_snapshot_service.py`)
  - **Given:** Assets with `0.1` and `0.2` balances.
  - **When:** Persisting daily snapshot.
  - **Then:** `total_net_worth == Decimal("0.3000")` and `breakdown` stores numeric JSON floats without drift.

- **`T-07` (`R-04`) — `GOLD`/`CRYPTO` valuation, `symbol=None` market asset, and `LIABILITY` with `include_in_net_worth=True` reducing net worth** `[MISSING TEST]`
  - **Given:** Active `GOLD`/`CRYPTO` holdings, a `STOCK` with `symbol=None`, and a `LIABILITY` with negative `book_value` and `include_in_net_worth=True`.
  - **When:** Capturing a daily snapshot.
  - **Then:** `LIABILITY` reduces `total_net_worth`; `symbol=None` uses `average_cost`; `GOLD`/`CRYPTO` use live quotes.

- **`T-08` (`R-06`, `R-07`) — Frontend `SnapshotStore` (`loadSeq`, min-1 series, auto-fit), `WidgetStore` (`localStorage` + corrupt JSON), and `buildTopHoldingSlices` (>5 holdings -> `'其他'`)** `[MISSING TEST]`
  - **Given:** Out-of-order `SnapshotStore.loadData` responses, attempting to uncheck the last visible series, corrupt `mywealth_widgets_v1` JSON, and 7 `TWD` stocks.
  - **When:** Mutating stores and computing `PIE_TW` slices.
  - **Then:** Stale snapshot responses are dropped; at least 1 series stays visible; corrupt `localStorage` falls back to defaults; `PIE_TW` caps at 4 holdings + `'其他'`.

- **`T-09` (`R-06`) — `TrendChartComponent` loading skeleton, empty state, and `< 4` snapshots summary fallback** `[COVERED]` (`trend-chart.spec.ts`)
  - **Given:** `isLoading=true`, 0 snapshots, or 2 snapshots.
  - **When:** Rendering `TrendChartComponent`.
  - **Then:** Displays skeleton, empty placeholder, or latest-point summary card rather than a sparse ECharts line.

## 3. Failure Modes & Security

- **`T-10` (`R-05`) — Stock quote failure (`ValueError`, `UpstreamUnavailableError`, or `price <= 0`) falls back to `average_cost`** `[COVERED]` (`backend/tests/test_snapshot_service.py` covers `ValueError`; `price <= 0` / `None` `[MISSING TEST]`)
  - **Given:** `market.get_stock_data` raises an exception or returns `price <= 0`.
  - **When:** Calling `SnapshotService.create_daily_snapshot`.
  - **Then:** Snapshot succeeds using `asset.average_cost` for that holding without aborting.

- **`T-11` (`R-05`) — FX rate failure (exception or `rate <= 0`) aborts user snapshot fail-closed with zero rows written** `[COVERED]` (`backend/tests/test_snapshot_service.py` covers exception; `rate <= 0` / `None` `[MISSING TEST]`)
  - **Given:** A foreign-currency asset when `market.get_exchange_rate` raises an exception or returns `<= 0`.
  - **When:** Calling `SnapshotService.create_daily_snapshot`.
  - **Then:** Raises error and persists zero `AssetSnapshot` rows (never falls back to `1.0`).

- **`T-12` (`R-01`) — `POST /api/snapshots/capture-all` fails closed when `CRON_SECRET` is unset (`503`), missing/wrong (`403`), or non-ASCII (`403`)** `[COVERED]` (`backend/tests/test_appsec.py`)
  - **Given:** `CRON_SECRET=None`, missing header, wrong secret, or non-ASCII header value.
  - **When:** Calling `POST /api/snapshots/capture-all`.
  - **Then:** Returns `503` when unset and `403` when invalid/non-ASCII without `500` or executing capture.

- **`T-13` (`R-02`) — `GET /api/snapshots` rejects unauthenticated callers, missing `snapshots:read` scope, and isolates cross-user rows** `[COVERED]` (`backend/tests/test_auth_and_idor.py`, `backend/tests/test_mcp_and_tokens.py`, `backend/tests/test_oauth.py`)
  - **Given:** Unauthenticated caller, token without `snapshots:read`, or User B querying while User A has snapshots.
  - **When:** Calling `GET /api/snapshots`.
  - **Then:** Unauthenticated returns `401`, missing scope returns `403`, and User B sees only User B's rows.
