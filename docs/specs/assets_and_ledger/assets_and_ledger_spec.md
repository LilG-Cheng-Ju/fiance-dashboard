# Assets & Ledger Specification

- **Status:** `Draft (Reverse-Engineered As-Is)`
- **Test Spec:** [assets_and_ledger_test.md](./assets_and_ledger_test.md)
- **Last Updated:** `2026-12-29`

## 1. Goal & Scope
- **Goal:** Provide fixed-point multi-currency asset tracking, moving-average cost basis accounting, linked cash funding deductions/credits, pending/liability settlement flows, and live portfolio valuation on the dashboard.
- **In Scope:**
  - `Asset` and `Transaction` REST CRUD (`/api/assets/*`, `/api/transactions/*`), ownership isolation, and `Numeric(20,8)` / `Numeric(18,4)` quantization (`decimal_utils.py`).
  - Moving-average inventory accounting (`inventory_accounting.py`) for `MARKET_ASSET_TYPES` (`STOCK`, `CRYPTO`, `GOLD`) and balance/FX-cost tracking for `SIMPLE_ASSET_TYPES` (`CASH`, `PENDING`, `LIABILITY`, `CREDIT_CARD`).
  - Linked funding ledger (`funding_ledger.py`) creating `TRANSFER_OUT` / `TRANSFER_IN` legs via `related_transaction_id` and atomic rollback on deletion.
  - Settlement flows: `SettleModalComponent` for `PENDING` items and `TransactionFormComponent` (`PAY_BILL` / `REPAY`) for `CREDIT_CARD` / `LIABILITY`.
  - Frontend valuation (`asset-performance.utils.ts`, `AssetPerformanceService`), `AssetStore`, `TransactionStore`, `DashboardComponent`, `TotalWealthCard`, and `AssetCollectionComponent` / `AssetFilterComponent`.
- **Non-Goals (Out of Scope):**
  - Live `yfinance` quote/FX fetching and caching (see [market_and_fx_spec.md](../market_and_fx/market_and_fx_spec.md)).
  - Daily `AssetSnapshot` persistence, allocation pies, and trend charts (see [snapshots_and_analytics_spec.md](../snapshots_and_analytics/snapshots_and_analytics_spec.md)).
  - In-place transaction editing (`PATCH /api/transactions` does not exist; corrections use delete + re-add).

## 2. Business Rules & Invariants
- **R-01 (Fixed-Point Decimal Precision):** All ledger math converts numeric inputs via `decimal_utils.to_decimal` (rejecting `bool`, `NaN`, `Inf`, blank strings; converting `float` via `Decimal(str(v))`). Monetary amounts (`book_value`, `amount`, `source_amount`, `balance_after`, `realized_pnl`) quantize to `0.0001` (`Numeric(18,4)`); quantities, prices, average costs, and FX rates quantize to `0.00000001` (`Numeric(20,8)`) using `ROUND_HALF_UP`. Zero-quantity tolerance is `QTY_EPSILON = 1e-6`.
- **R-02 (Asset Partition & Genesis Transaction):** `MARKET_ASSET_TYPES = {STOCK, CRYPTO, GOLD}` initialize `book_value = initial_total_cost` and `average_cost = initial_total_cost / initial_quantity` (if `qty != 0`). `SIMPLE_ASSET_TYPES = {CASH, PENDING, LIABILITY, CREDIT_CARD}` initialize `book_value = initial_quantity` (with foreign `CASH` deriving `average_cost` from `TWD` `source_amount / qty`, pre-multiplied `initial_total_cost / qty`, or `exchange_rate`). A genesis `INITIAL` transaction is persisted only when `initial_total_cost != 0 or initial_quantity != 0`.
- **R-03 (Transaction Direction & Input Validation):** `AssetCreate` requires non-blank `name`, 3-letter uppercase ISO-4217 `currency`, finite numbers, `exchange_rate > 0` if set, and `source_amount >= 0` if set. `AssetUpdate` rejects explicit `null` for `name` or `include_in_net_worth`. `TransactionCreate` enforces `BUY => quantity_change > 0 and amount <= 0`, `SELL => quantity_change < 0 and amount >= 0`, `price_at_transaction >= 0`, `source_amount >= 0`, and `exchange_rate > 0`.
- **R-04 (Moving-Average Market Accounting & Oversell Guard):** For `MARKET_ASSET_TYPES`:
  - `quantity_change > 0`: adds `abs(amount)` to `book_value`, adds `quantity_change` to `quantity`, recomputes `average_cost = book_value / quantity`, and reactivates `ARCHIVED -> ACTIVE`.
  - `quantity_change < 0`: rejects oversells where `abs(quantity_change) > cur_qty + QTY_EPSILON` with `400`. Partial sells remove `sell_qty * cur_avg` from `book_value` (preserving `average_cost`) and record `realized_pnl = amount - cost_removed`. Full sells (`remaining_qty <= QTY_EPSILON`) remove full `cur_book`, record `realized_pnl`, set `quantity = 0`, `book_value = 0`, and `status = ARCHIVED`.
  - `quantity_change == 0` (e.g., cash `DIVIDEND`): preserves `quantity`, `book_value`, and `average_cost`; `realized_pnl = None`.
- **R-05 (Simple Asset & Foreign Cash Weighted FX Basis):** For `SIMPLE_ASSET_TYPES`, transactions add `amount` to `book_value` and `quantity_change` (or `amount` if `quantity_change == 0`) to `quantity`. For `CASH` inflows (`amount > 0`), `average_cost` updates as a weighted average using `source_amount` (or `amount` if `source_amount` is `None`).
- **R-06 (Linked Funding Ledger):** Supplying `source_asset_id` (must be owned by caller and `!= target_asset_id`, else `404`/`400`):
  - For `AssetCreate` and all `TransactionCreate` types except `SELL`/`WITHDRAW`: deducts `source_asset` (`TRANSFER_OUT`, negative amount; no-op if `<= 0`; overdraft permitted; decrements `source_asset.quantity` only for `SIMPLE_ASSET_TYPES`) and sets `related_transaction_id` on the primary transaction.
  - For `SELL` / `WITHDRAW` `TransactionCreate`: credits destination account (`TRANSFER_IN`, positive amount) and requires a resolvable base cost for empty foreign `CASH` accounts (`dest_currency == "TWD"`, `origin_currency == "TWD"`, explicit `exchange_rate > 0`, or `dest.average_cost > 0`; else `400`).
- **R-07 (Atomic Rollback on Delete):** `DELETE /api/transactions/{id}` rolls back asset balances (blocking market buy rollbacks that would yield `quantity < -QTY_EPSILON` with `400`, restoring market sell cost via `tx.amount - tx.realized_pnl`, archiving/reactivating at `QTY_EPSILON`) and recursively deletes/rolls back `related_transaction_id` chains (cycle-guarded) in one DB commit. `DELETE /api/assets/{id}` rolls back external linked funding transactions (1 hop), clears inbound `related_transaction_id` pointers to `NULL`, and cascade-deletes the asset and its transactions.
- **R-08 (Ownership & Scope Enforcement):** All asset/transaction routes filter strictly by `auth_ctx.user.uid` (`404` on cross-user access) and enforce scopes (`assets:read`, `assets:write`, `transactions:read`, `transactions:write`).
- **R-09 (Pending & Liability Settlement Flows):**
  - `PENDING` items (`amount != 0`) open `SettleModalComponent`, which filters same-currency active `CASH` accounts (or standalone deletion) and executes a 2-step frontend sequence: (1) `POST /api/transactions` (`DEPOSIT` for receivable `amount > 0`, `WITHDRAW` for payable `amount < 0`), guarded by `linkedTxCreatedForId` to prevent duplicate Step 1 on retry, followed by (2) `DELETE /api/transactions/{id}` on the pending entry.
  - `CREDIT_CARD` and `LIABILITY` repayments use `TransactionFormComponent` (`PAY_BILL` / `REPAY`), submitting `TransactionType.DEPOSIT` with optional `source_asset_id` funding deduction.
- **R-10 (Frontend Asset Performance & Fail-Closed FX):** `asset-performance.utils.ts` evaluates `CASH_LIKE_TYPES` at `nativeMarketValue = quantity` and market assets at `quantity * marketPrice` (falling back to `book_value` when `marketPrice <= 0`). When a foreign asset lacks a positive finite `rateToBase`, `fxUnavailable = true` and `baseMarketValue`, `baseBookValue`, and non-base `unrealizedPnl` are `null` (never defaulting to `1.0`). Foreign `CASH` computes FX PnL from `(validRate - average_cost) * quantity`; base `CASH`/`LIABILITY`/`CREDIT_CARD`/`PENDING` report `0` PnL; market assets compute price PnL `(nativeMarketValue - book_value) * validRate` and (when transaction history is supplied) replay chronological base cost for `totalPnl` (yielding `totalReturnRate = Infinity` when `totalBaseCost === 0 && totalPnl > 0`).
- **R-11 (Dashboard Wealth Rollup & Filtering):** `DashboardComponent` displays `activeAssets()` only, computes `totalWealth` strictly over `include_in_net_worth && baseMarketValue !== null` assets, computes `TotalWealthCard` 4-bucket allocation (`stock`, `cash`, `other`, `liability`) summing to `100%` via largest-remainder rounding, and filters cards by `AssetType` and `currency`.

## 3. Data Model & API Contract
- **Storage / Schema (`backend/src/models.py`):**
  - `assets`: `id` (PK), `name`, `user_id` (indexed `String`), `asset_type` (`Enum(AssetType)`), `status` (`ACTIVE | ARCHIVED`), `include_in_net_worth` (`Boolean`), `quantity` / `average_cost` (`Numeric(20,8)`), `book_value` (`Numeric(18,4)`), `currency` (`String(3)`), `symbol` (nullable), `meta_data` (`MutableDict` JSON). Cascade `delete-orphan` to `transactions`.
  - `transactions`: `id` (PK), `asset_id` (FK `assets.id`, indexed), `user_id` (indexed `String`), `transaction_type` (`Enum(TransactionType)`), `amount` / `source_amount` / `balance_after` / `realized_pnl` (`Numeric(18,4)`), `quantity_change` / `price_at_transaction` / `exchange_rate` (`Numeric(20,8)`), `source_currency` (`String(3)`), `note`, `related_transaction_id` (nullable `Integer`), `transaction_date` (`UTCDateTime`).
- **Interfaces / Endpoints:**
  | Endpoint / Method | Scope | Input Contract | Success | Domain Errors |
  | :--- | :--- | :--- | :--- | :--- |
  | `GET /api/assets/` | `assets:read` | None | `200 list[AssetResponse]` (all statuses) | `401`, `403` |
  | `POST /api/assets/` | `assets:write` | `AssetCreate` | `201 AssetResponse` (+ async logo task if `symbol`) | `400`, `401`, `403`, `404` (`source_asset_id`), `422` |
  | `PATCH /api/assets/{asset_id}` | `assets:write` | `AssetUpdate` (`exclude_unset`) | `200 AssetResponse` (+ async logo task if `symbol` set/missing logo) | `401`, `403`, `404`, `422` |
  | `DELETE /api/assets/{asset_id}` | `assets:write` | Path `asset_id` | `200 {"message": ...}` | `400` (invalid rollback), `401`, `403`, `404` |
  | `GET /api/assets/{asset_id}/transactions` | `transactions:read` | `limit` (`1..500`, default `20`) | `200 list[TransactionResponse]` (`transaction_date DESC, id DESC`) | `401`, `403`, `404`, `422` |
  | `POST /api/transactions` | `transactions:write` | `TransactionCreate` | `200 TransactionResponse` | `400`, `401`, `403`, `404`, `422` |
  | `DELETE /api/transactions/{transaction_id}` | `transactions:write` | Path `transaction_id` | `200 {"message": ...}` | `400` (negative qty rollback), `401`, `403`, `404` |
- **State Transitions / Failure Paths:**
  - `AssetStore` uses `loadSeq` guards on reloads and triggers a 5s delayed reload for newly created unfunded `STOCK`/`CRYPTO`/`GOLD` assets to pick up background logo enrichment.
  - `TransactionStore` guards `loadTransactions` with `loadSeq` and clears state on modal close / auth logout.

## 4. Key User Flows & UI States
- **Dashboard & Filtering:** Renders `TotalWealthCard` (net worth, ROI, debt, pending, 100% allocation bar, privacy masking), `AssetCollectionComponent` with `AssetFilterComponent` (type + currency apply panel, keyboard navigation), and error/missing-FX retry banner.
- **Add / Edit Asset:** `DashboardComponent.onAddAsset()` checks `FREE_USER_ASSET_LIMIT = 5` (for `USER` role) -> `AssetTypePickerComponent` -> `MarketAssetFormComponent` or `SimpleAssetFormComponent` (fail-closed if foreign funding FX rate unavailable).
- **Asset Detail & Transactions:** `AssetDetailModalComponent` shows `AssetSummaryComponent`, month-grouped `TransactionCollectionComponent` (type chip filter + IME-safe search), `TransactionFormComponent`, and `SettleModalComponent` (for `PENDING` items). Visual tokens defer to [DESIGN.md](../../../DESIGN.md).

## 5. Existing Context & Constraints
- `AssetResponse` and `TransactionResponse` serialize `Decimal` fields as JSON `float` for Angular compatibility while preserving fixed-point precision in DB and backend arithmetic.
- Background task `AssetService.fetch_and_update_logo` calls `market.get_stock_profile` (see [market_and_fx_spec.md](../market_and_fx/market_and_fx_spec.md)) after creating or updating assets with `symbol`.

## 6. Open Questions (`[TBD]`)
- `[TBD]` **Non-atomic `SettleModalComponent` & foreign cash FX skew:** Settlement runs two separate HTTP requests (`POST /api/transactions` then `DELETE /api/transactions/{id}`); closing after Step 2 fails leaves an orphan cash transaction. For non-TWD `PENDING` assets, Step 1 sends `exchange_rate: undefined` without `source_amount`, causing `apply_simple_transaction` to default `added_base_cost` to 1:1 and skew foreign `CASH` `average_cost`.
- `[TBD]` **`AssetStore.deleteAsset()` does not refresh linked source cash:** Removing a funded asset locally filters `assets` without calling `getAssets()`, leaving the rolled-back source cash balance stale in UI until manual refresh.
- `[TBD]` **Funded market asset creation skips logo backfill timer:** `AssetStore.addAsset()` returns early after refreshing funded assets, skipping the 5-second logo reload timer for newly created funded `STOCK`/`CRYPTO`/`GOLD` assets.
- `[TBD]` **Hardcoded `"TWD"` base currency in backend ledger:** `compute_initial_valuation`, `AssetService.create_asset`, and `apply_funding_credit` hardcode `"TWD"` despite frontend `SettingsStore` allowing other `baseCurrency` values.
- `[TBD]` **`AssetSummaryComponent` unrealized PnL currency mismatch:** `asset-performance.utils.ts` computes `unrealizedPnl` in `baseCurrency`, but `AssetSummaryComponent.unrealizedPnlDisplay` formats it with `asset.displayCurrency` (foreign currency when `showOriginalCurrency === true`).
- `[TBD]` **`calculateTotalBaseCost` 50-transaction truncation & tie-breaking:** `AssetDetailModalComponent` loads only the latest `50` transactions, so assets with `>50` entries produce inaccurate `totalPnl`/`avgExchangeRate`; replay also omits `id` tie-breaking for equal timestamps and ignores `source_amount`.
- `[TBD]` **`TotalWealthCard.netPending` ignores `include_in_net_worth`:** Sums all `PENDING` assets regardless of `include_in_net_worth`, unlike `netWorth`, `marketStats`, `totalDebt`, and `allocationSlices`.
- `[TBD]` **One-way `related_transaction_id` & archived `average_cost` inconsistency:** Deleting a funding `TRANSFER_OUT`/`TRANSFER_IN` directly does not roll back the primary transaction and leaves a dangling `related_transaction_id`. Full sell preserves prior `average_cost` while buy-rollback to zero resets `average_cost = 0`.
- `[TBD]` **UI `DIVIDEND` action stubbed with `qtySign: 1` mismatch:** `AssetDetailModalComponent` intercepts `STOCK` `DIVIDEND` with a "coming soon" toast, while `transaction-form.utils.ts` currently maps `DIVIDEND` to `{ amountSign: 1, qtySign: 1 }` (conflicting with backend zero-quantity cash dividend semantics; must be reconciled before enabling in UI).
