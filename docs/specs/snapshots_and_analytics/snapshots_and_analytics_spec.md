# Snapshots & Analytics Specification

- **Status:** `Draft (Reverse-Engineered As-Is)`
- **Test Spec:** [snapshots_and_analytics_test.md](./snapshots_and_analytics_test.md)
- **Last Updated:** `2026-12-29`

## 1. Goal & Scope
- **Goal:** Capture idempotent daily per-user net-worth snapshots in `Asia/Taipei` (`UTC+8`) via Cloud Scheduler or MCP, and render historical trend charts, allocation donuts, and customizable analytics widgets on the dashboard.
- **In Scope:**
  - `AssetSnapshot` schema (`_user_date_uc`), `GET /api/snapshots`, and `POST /api/snapshots/capture-all` (`X-Cron-Secret` verification).
  - `SnapshotService` net-worth rollup (`include_in_net_worth`, liability reduction, `AssetType` breakdown) and explicit cross-domain error contract with `backend/src/services/market.py`.
  - Frontend `SnapshotService`, `SnapshotStore`, `snapshot-chart.utils.ts`, `chart-tokens.utils.ts`, `TrendCardComponent`, `TrendChartComponent`, `AllocationPieComponent`, `WidgetStore`, `widget.config.ts`, and `WidgetCollectionComponent`.
- **Non-Goals (Out of Scope):**
  - Underlying `yfinance` quote/FX fetching, caching, and circuit-breaker internals (see [market_and_fx_spec.md](../market_and_fx/market_and_fx_spec.md)).
  - MCP `list_snapshots` / `capture_snapshot` transport wiring (see [mcp_and_ops_spec.md](../mcp_and_ops/mcp_and_ops_spec.md)).

## 2. Business Rules & Invariants
- **R-01 (Fail-Closed Cron Secret Authentication):** `POST /api/snapshots/capture-all` requires `Settings.cron_secret` (blank strings normalize to `None`):
  - If `cron_secret is None`: returns `503 Service Unavailable` (`"Cron secret is not configured"`).
  - Compares `X-Cron-Secret` against `cron_secret` via UTF-8 `secrets.compare_digest` (handling non-ASCII bytes without `500`); missing or mismatched header returns `403 Forbidden` (`"Invalid Cron Secret"`).
- **R-02 (Business Date Timezone `Asia/Taipei` UTC+8):** Daily snapshot dates use explicit `TAIPEI_TZ = UTC+8` (`app_today()`):
  - `POST /api/snapshots/capture-all` defaults `target_date` to `app_today() - 1 day` (yesterday in `UTC+8`) and iterates only `User.is_active == True`.
  - `SnapshotService.create_daily_snapshot` defaults `target_date` to `app_today()`.
  - `GET /api/snapshots` defaults `end_date = app_today()`, `start_date = end_date - 365 days`, returning inclusive `[start_date, end_date]` ordered `snapshot_date ASC` for `auth_ctx.user.uid` (`snapshots:read` scope).
- **R-03 (Idempotent Daily Upsert):** One `AssetSnapshot` row exists per `(user_id, snapshot_date)` enforced by `UniqueConstraint("_user_date_uc")`. Re-capturing the same user and date updates `total_net_worth` and `breakdown` in place.
- **R-04 (Net-Worth & Breakdown Rollup Rules):** `SnapshotService.create_daily_snapshot` evaluates only `Asset.status == ACTIVE` assets and normalizes values to `"TWD"`:
  - `MARKET_ASSET_TYPES` (`STOCK`, `CRYPTO`, `GOLD`) value at `quantity * current_price`; non-market types (`CASH`, `PENDING`, `LIABILITY`, `CREDIT_CARD`) value at `book_value`.
  - `total_net_worth` sums `base_market_value` across active assets where `include_in_net_worth` is truthy (liabilities/credit cards reduce net worth via negative `book_value`).
  - `breakdown` is keyed by `asset.asset_type.value` and includes assets where `include_in_net_worth` is truthy **or** `asset_type in {LIABILITY, CREDIT_CARD}` (excluded non-liabilities are omitted from both `total_net_worth` and `breakdown`).
  - Final `total_net_worth` is quantized with `quantize_amount` (`Numeric(18,4)`, `ROUND_HALF_UP`); each `breakdown` entry is persisted as `float(quantize_amount(v))`.
- **R-05 (Cross-Domain Contract — `snapshot_service.py` -> `market.py` Quote vs. FX Failure):**
  - **Stock/Market Quote Failure (`market.get_stock_data`):** If `asset.symbol` is empty, `quote["price"]` is `None`/`<= 0`, or `market.get_stock_data` raises *any* `Exception` (including `ValueError`, `TimeoutError`, or `UpstreamUnavailableError` per [market_and_fx_spec.md](../market_and_fx/market_and_fx_spec.md) `R-05`), `SnapshotService` logs a warning, **falls back to `asset.average_cost` (cost basis)**, and continues without aborting the user snapshot.
  - **FX Rate Failure (`market.get_exchange_rate`):** If `raw_rate` is `None`/`<= 0` or `market.get_exchange_rate` raises *any* `Exception` (per [market_and_fx_spec.md](../market_and_fx/market_and_fx_spec.md) `R-01`, `R-05`), `SnapshotService` **fails closed** by logging an error and re-raising, writing **zero** snapshot rows for that user (never substituting `1.0`).
  - **Batch Isolation:** `capture_all_users_snapshots` wraps each user's capture in `try/except`, calls `db.rollback()`, increments `failed`, and continues processing remaining users. The HTTP response returns `200 {"message": ..., "total": N, "succeeded": S, "failed": F}` without leaking user IDs or tracebacks.
- **R-06 (Frontend Trend Chart, Smart Range & Series Cap):**
  - `SnapshotStore` loads snapshots from `'2026-01-01'` with `loadSeq` stale-response protection, auto-selects initial `timeRange` via `selectSmartTimeRange(count)` (`<=10 -> '1W'`, `<=50 -> '1M'`, `<=150 -> '3M'`, `0 or >150 -> '1Y'`), and enforces `>= 1` visible series in `toggleSeries`.
  - `buildTrendSeriesData` caps rendered series at `MAX_VISIBLE_TREND_SERIES = 6`, assigns distinct grayscale-accessible stroke patterns (`solid`/`dashed`/`dotted`), places debt series (`LIABILITY`, `CREDIT_CARD`) on secondary `yAxisIndex: 1`, and renders `< 4` points as a summary fallback instead of a sparse line chart.
  - Privacy mode masks Y-axis labels and latest summary as `'****'` and tooltip/table values as `'已隱藏'`.
- **R-07 (Frontend Allocation Pies & Widget Persistence):**
  - `WIDGET_REGISTRY` defines 3 widgets rendered in fixed registry order: `PIE_ASSET` (positive `include_in_net_worth` assets excluding `CREDIT_CARD`/`LIABILITY`/`PENDING`), `PIE_TW` (`TWD` `STOCK`s: all holdings when `<= 5`, or top 4 + `'其他'` when `> 5`), and `PIE_US` (`USD` `STOCK`s: all holdings when `<= 5`, or top 4 + `'其他'` when `> 5`).
  - `AllocationPieComponent` HTML-escapes tooltips, provides a toggleable accessible summary table, and masks amounts in privacy mode while preserving percentages (`toFixed(1)%`).
  - `WidgetStore` persists non-empty `selectedWidgets` to `localStorage['mywealth_widgets_v1']` (falling back to defaults on missing/corrupt JSON) and `WidgetCollectionComponent` persists collapse state via `SettingsStore.widgetsCollapsed`.

## 3. Data Model & API Contract
- **Storage / Schema (`backend/src/models.py`):**
  - `asset_snapshots`: `id` (PK), `user_id` (FK `users.uid`, indexed), `snapshot_date` (`Date`, indexed), `total_net_worth` (`Numeric(18,4)`), `breakdown` (`MutableDict` JSON `dict[str, float]`). `UniqueConstraint("user_id", "snapshot_date", name="_user_date_uc")`.
- **Interfaces / Endpoints:**
  | Endpoint / Method | Auth | Input Contract | Success | Domain Errors |
  | :--- | :--- | :--- | :--- | :--- |
  | `POST /api/snapshots/capture-all` | `X-Cron-Secret` | Query `target_date?: date`, Header `X-Cron-Secret` | `200 { message, total, succeeded, failed }` | `403` (invalid secret), `503` (secret unset), `422` |
  | `GET /api/snapshots` | `require_scope("snapshots:read")` | Query `start_date?: date`, `end_date?: date` | `200 list[AssetSnapshotResponse]` (`snapshot_date ASC`) | `401`, `403`, `422` |
- **State Transitions / Failure Paths:**
  - `SnapshotStore.reset()` increments `loadSeq` and resets state on `AuthStore` logout.
  - `TrendChartComponent` re-reads CSS chart tokens (`readChartTokens`) reactively when `settingsStore.resolvedTheme()` or `settingsStore.marketConvention()` changes.

## 4. Key User Flows & UI States
- **Trend Card (`TrendCardComponent` / `TrendChartComponent`):** Loading skeleton (`isLoading && dates.length === 0`) -> empty state -> `< 4` snapshots summary card -> ECharts dual-axis line chart with range chips (`1W..ALL`), series toggle chips (disabled unselected chips at 6-line cap), mobile collapse, and toggleable accessible data table.
- **Widget Collection (`WidgetCollectionComponent` / `AllocationPieComponent`):** Settings popover (`cdkMenu` + `cdkMenuItemCheckbox`) to toggle available pie widgets, per-card `'明細'` / `'隱藏明細'` toggle for accessible tables, and collapse toggle. Visual tokens follow [DESIGN.md](../../../DESIGN.md).

## 5. Existing Context & Constraints
- Single-user on-demand snapshot capture has no REST endpoint; it is exposed only via MCP `capture_snapshot` (`assets:write` scope; see [mcp_and_ops_spec.md](../mcp_and_ops/mcp_and_ops_spec.md)).
- `DashboardComponent.refreshDashboard()` reloads assets, live quotes, and FX rates, but does not reload `SnapshotStore`.

## 6. Open Questions (`[TBD]`)
- `[TBD]` **TWD-only snapshots displayed with non-TWD `baseCurrency` symbol:** Backend `SnapshotService` hardcodes `base_currency = "TWD"`, yet `TrendCardComponent` passes `settingsStore.baseCurrency()` to `TrendChartComponent`, formatting TWD numbers with a non-TWD currency symbol without conversion.
- `[TBD]` **Hardcoded `'2026-01-01'` floor:** `SnapshotStore.loadData()` and `getCutoffDate('ALL')` hardcode `'2026-01-01'`, omitting any pre-2026 snapshot records.
- `[TBD]` **Excluded foreign non-liability assets can abort snapshot on FX failure:** `snapshot_service.py` resolves FX rates before checking `include_in_net_worth` / `is_liability_type`, so an excluded foreign cash asset aborts the user's snapshot if its FX lookup fails.
- `[TBD]` **Non-atomic check-then-insert upsert:** `create_daily_snapshot` queries then inserts/updates instead of `ON CONFLICT DO UPDATE`, risking `IntegrityError` on `_user_date_uc` under concurrent triggers.
- `[TBD]` **Client UTC vs server `UTC+8` cutoff mismatch:** Backend stores `Asia/Taipei` dates, whereas frontend `filterSnapshotsByRange` computes local `Date` offsets then formats cutoffs with `.toISOString().split('T')[0]` (UTC).
- `[TBD]` **`WidgetStore` empty selection persistence, missing `Array.isArray` guard & orphaned `'RATE_LIST'`:** `WidgetStore` `onInit` effect skips `localStorage.setItem` when `selected.length === 0`, `initSelection` casts `JSON.parse(saved)` without checking `Array.isArray`, and `WidgetCollectionComponent`'s `effect()` re-runs `initSelection()` on `assets()` updates (potentially restoring cleared selections). `'RATE_LIST'` remains in `WidgetType` union but is unused.
- `[TBD]` **`PENDING` analytics asymmetry, `MAX_VISIBLE_TREND_SERIES` store guard, and FK cascade:** `PENDING` is persisted in backend `breakdown` but excluded from `ChartSeriesType` and `PIE_ASSET`; `SnapshotStore.toggleSeries` does not enforce the 6-series cap (only UI/utils do); `AssetSnapshot.user_id` FK lacks `ondelete="CASCADE"`.
