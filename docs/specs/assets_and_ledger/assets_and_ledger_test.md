# Assets & Ledger Test Specification

- **Spec:** [assets_and_ledger_spec.md](./assets_and_ledger_spec.md)
- **Automated Test Suites:**
  - Backend: `backend/tests/test_asset_service.py`, `backend/tests/test_transaction_service.py`, `backend/tests/test_auth_and_idor.py`
  - Frontend: `frontend/src/app/core/utils/asset-performance.utils.spec.ts`, `frontend/src/app/core/services/asset-performance.service.spec.ts`, `frontend/src/app/core/store/store-concurrency.spec.ts`, `frontend/src/app/pages/dashboard/dashboard.spec.ts`, `frontend/src/app/components/cards/total-wealth-card.spec.ts`, `frontend/src/app/components/widgets/asset-summary.spec.ts`, `frontend/src/app/components/modals/settle-modal.spec.ts`, `frontend/src/app/components/forms/asset-form.utils.spec.ts`, `frontend/src/app/components/forms/market-asset-form.spec.ts`, `frontend/src/app/components/forms/simple-asset-form.spec.ts`, `frontend/src/app/components/forms/transaction-form.utils.spec.ts`, `frontend/src/app/components/forms/transaction-form.spec.ts`, `frontend/src/app/components/lists/transaction-collection.spec.ts`, `frontend/src/app/components/lists/transaction-item.spec.ts`, `frontend/src/app/components/lists/transaction-list.utils.spec.ts`, `frontend/src/app/core/utils/format.utils.spec.ts`

## 1. Happy Path

- **`T-01` (`R-02`, `R-06`) — Create simple and market assets with genesis valuation and optional funding deduction** `[COVERED]` (`backend/tests/test_asset_service.py`)
  - **Given:** An authenticated user with an existing TWD cash account.
  - **When:** Creating a `CASH` asset, a `STOCK` asset, and a funded asset referencing `source_asset_id`.
  - **Then:** `book_value`, `quantity`, and `average_cost` match `compute_initial_valuation`, genesis `INITIAL` transactions are created, and `source_asset` receives a linked `TRANSFER_OUT` deduction.

- **`T-02` (`R-04`) — Market `BUY` updates moving-average cost and reactivates archived asset; partial/full `SELL` records `realized_pnl` and archives at zero** `[COVERED]` (`backend/tests/test_transaction_service.py`)
  - **Given:** A `STOCK` asset with initial shares.
  - **When:** Recording `BUY`, partial `SELL`, full `SELL`, and subsequent `BUY`.
  - **Then:** `average_cost` updates on `BUY`, stays invariant on partial `SELL`, records exact `realized_pnl`, sets `status=ARCHIVED` at zero quantity, and reactivates to `ACTIVE` on repurchase.

- **`T-03` (`R-05`) — Foreign `CASH` inflows/outflows track weighted-average FX cost; `LIABILITY`/`CREDIT_CARD` accumulate and repay** `[COVERED]` (`backend/tests/test_transaction_service.py`)
  - **Given:** A foreign `CASH` asset (USD) and `LIABILITY`/`CREDIT_CARD` assets.
  - **When:** Applying inflows with `source_amount`, outflows, charges, and repayments (`DEPOSIT`).
  - **Then:** Weighted FX `average_cost` updates on inflows, remains stable on outflows, and debt balances accumulate/reduce accurately.

- **`T-04` (`R-06`, `R-07`) — Linked funding deduction (`BUY`) and destination credit (`SELL`/`WITHDRAW`) roll back recursively on delete** `[COVERED]` (`backend/tests/test_asset_service.py`, `backend/tests/test_transaction_service.py`)
  - **Given:** Transactions or assets linked to a funding/destination cash account via `related_transaction_id`.
  - **When:** Deleting the primary transaction or funded asset.
  - **Then:** Both primary and linked cash balances roll back atomically and inbound `related_transaction_id` references are cleared.

- **`T-05` (`R-09`) — `SettleModalComponent` settles TWD/foreign `PENDING` receivable/payable into same-currency cash with fail-closed FX cost basis, or deletes standalone** `[COVERED]` (`frontend/src/app/components/modals/settle-modal.spec.ts`)
  - **Given:** TWD and foreign (`USD`) `PENDING` transactions (`amount > 0` or `amount < 0`), matching-currency active `CASH` accounts, and valid vs. missing/invalid `USD-TWD` FX rates.
  - **When:** Submitting settlement with a target cash account (or standalone `null`), retrying after Step 2 failure, or attempting foreign `INFLOW` settlement while `USD-TWD` FX is unavailable/invalid.
  - **Then:** Foreign `INFLOW` sends `exchange_rate`, `source_amount = abs(amount) * rate`, and `source_currency = 'TWD'` (and fails closed without API calls when FX is missing/invalid); `linkedTxCreatedForId` prevents duplicate Step 1 on Step-2 retry; standalone delete and foreign `OUTFLOW` succeed without requiring FX.

- **`T-06` (`R-10`, `R-11`) — Frontend `asset-performance` valuation, `AssetSummaryComponent` `baseCurrency` PnL formatting, `TotalWealthCard` 100% allocation bar, and Dashboard filtering** `[COVERED]` (`asset-performance.utils.spec.ts`, `asset-performance.service.spec.ts`, `asset-summary.spec.ts`, `total-wealth-card.spec.ts`, `dashboard.spec.ts`; `AssetFilterComponent` / `AssetCollectionComponent` / `AssetDetailModalComponent` `[MISSING TEST]`)
  - **Given:** Mixed base/foreign cash, market holdings, liabilities, and pending assets (including `showOriginalCurrency = true` with `baseCurrency` `TWD` or `USD`).
  - **When:** Computing performance and rendering Dashboard / `TotalWealthCard` / `AssetSummaryComponent`.
  - **Then:** Market values, FX PnL, chronological `totalPnl`, `totalWealth`, and 4-bucket allocation percentages (summing to `100%`) match exact formulas; `AssetSummaryComponent` formats `unrealizedPnl` and `totalPnl` strictly in `baseCurrency` even when `displayAmount` is in `displayCurrency`; privacy mode masks amounts.

## 2. Edge Cases & Boundaries

- **`T-07` (`R-01`, `R-02`) — Zero-balance asset skips genesis tx; foreign cash avoids double-FX; `source_amount=0` preserved; Decimal precision avoids float drift** `[COVERED]` (`backend/tests/test_asset_service.py`, `backend/tests/test_transaction_service.py`)
  - **Given:** Zero-balance `AssetCreate`, foreign cash with pre-multiplied `initial_total_cost`, explicit `source_amount=0`, and `0.1 + 0.2` decimal transactions.
  - **When:** Creating assets and transactions.
  - **Then:** Zero-balance creates 0 genesis transactions; foreign cash sets exact `average_cost` without double-FX; `source_amount=0` persists as `0.0000`; `book_value` equals exact `Decimal` quantization.

- **`T-08` (`R-04`, `R-07`) — Zero-quantity `DIVIDEND` preserves market cost basis on create and delete; explicit `transaction_date` propagates to linked leg** `[COVERED]` (`backend/tests/test_transaction_service.py`)
  - **Given:** A `STOCK` asset with a `DIVIDEND` (`quantity_change=0`) and a backdated funded transaction.
  - **When:** Creating and deleting the dividend, and inspecting linked transfer timestamps.
  - **Then:** Market `quantity`, `book_value`, and `average_cost` remain unchanged; linked transfer inherits `transaction_date`.

- **`T-09` (`R-03`, `R-04`, `R-07`) — Invalid inputs, oversells, invalid buy rollbacks, and explicit `null` updates rejected** `[COVERED]` (`backend/tests/test_asset_service.py`, `backend/tests/test_transaction_service.py`, `backend/tests/test_appsec.py`)
  - **Given:** `BUY` with positive `amount` or `qty <= 0`, `SELL` exceeding `cur_qty + 1e-6`, deleting a `BUY` when remaining quantity would turn negative, or `PATCH /api/assets/{id}` with `name: null`.
  - **When:** Submitting the mutation.
  - **Then:** Rejected with `422` (schema) or `400` (domain guard) with zero persisted side effects.

- **`T-10` (`R-10`) — Frontend `asset-performance` edge cases: `marketPrice <= 0` fallback, unordered tx replay, zero `book_value`, and missing foreign FX history** `[COVERED]` (`asset-performance.utils.spec.ts`, `asset-performance.service.spec.ts`)
  - **Given:** Market asset with `marketPrice = 0`, out-of-order buy/sell history, zero `book_value`, or foreign buy with `exchange_rate = 1.0` and no `source_amount`.
  - **When:** Calling `computeAssetPerformance`.
  - **Then:** Falls back to `book_value` when `marketPrice <= 0`, replays chronologically, handles zero `book_value` without `NaN`, and returns `totalPnl = undefined` when foreign base cost is unpriced.

- **`T-11` (`R-07`) — Frontend `AssetStore` & `TransactionStore` concurrency guards and funded-asset delete refresh** `[COVERED]` (`store-concurrency.spec.ts`)
  - **Given:** Overlapping `AssetStore` mutations, `AssetStore.deleteAsset` on a funded asset with linked cash rollback (plus mid-flight `reset()` and post-delete refresh failure), or `TransactionStore.loadTransactions` interrupted by `clearState()`/`reset()`.
  - **When:** Deleting assets or resolving older HTTP responses out of order.
  - **Then:** `AssetStore.deleteAsset` re-fetches `getAssets()` so rolled-back linked funding cash updates immediately (falling back to local removal + error if refresh fails), and stale responses are dropped via `loadSeq` without overwriting newer/reset state.

- **`T-12` (`R-02`, `R-08`) — HTTP `/api/transactions` & `limit=501` bounds, background logo enrichment (`AssetService.fetch_and_update_logo`), and HTTP `DELETE /api/transactions/{id}` IDOR** `[COVERED]` (`backend/tests/test_appsec.py`, `backend/tests/test_mcp_and_tokens.py`, `backend/tests/test_oauth.py` cover `limit=501` -> `422` and HTTP `POST`/`DELETE /api/transactions`; `AssetService.fetch_and_update_logo` and HTTP `DELETE /api/transactions/{id}` cross-user `404` IDOR `[MISSING TEST]`)
  - **Given:** `POST /api/assets/` with `symbol`, `GET /api/assets/{id}/transactions?limit=501`, HTTP `POST /api/transactions`, and cross-user `DELETE /api/transactions/{id}`.
  - **When:** Invoking endpoints via `TestClient`.
  - **Then:** Logo task sanitizes and persists `website`/`logo_url` without failing creation; `limit > 500` returns `422`; `POST /api/transactions` returns `200`; cross-user `DELETE /api/transactions/{id}` returns `404`.

## 3. Failure Modes & Security

- **`T-13` (`R-06`) — Crediting an empty foreign `CASH` account without FX rate fails closed (`400`)** `[COVERED]` (`backend/tests/test_transaction_service.py`)
  - **Given:** A zero-balance USD `CASH` destination account with `average_cost = 0` and a non-TWD `SELL`/`WITHDRAW` omitting `exchange_rate`.
  - **When:** Creating the linked transaction.
  - **Then:** Rejected with `400` (`"Exchange rate is required when crediting an empty foreign currency account"`).

- **`T-14` (`R-10`, `R-11`) — Missing or invalid FX rate fails closed in frontend valuation and excludes asset from net worth** `[COVERED]` (`asset-performance.utils.spec.ts`, `total-wealth-card.spec.ts`, `dashboard.spec.ts`, `simple-asset-form.spec.ts`, `transaction-form.spec.ts`)
  - **Given:** A USD asset when `USD-TWD` rate is `null`, `0`, `-1`, or `NaN`.
  - **When:** Computing asset performance, Dashboard `totalWealth`, or submitting a cross-currency form.
  - **Then:** `fxUnavailable = true`, `baseMarketValue = null`, asset is excluded from `totalWealth` with missing-FX banner, and cross-currency form submission is blocked.

- **`T-15` (`R-08`) — Cross-user asset and transaction access denied with `404` and scope enforcement** `[COVERED]` (`backend/tests/test_asset_service.py`, `backend/tests/test_auth_and_idor.py`, `backend/tests/test_mcp_and_tokens.py`)
  - **Given:** User B targeting User A's `asset_id`, `source_asset_id`, or `transaction_id`, or a token missing `assets:write` / `transactions:write`.
  - **When:** Calling `GET`/`PATCH`/`DELETE` asset or transaction endpoints.
  - **Then:** Cross-user access returns `404` with zero mutations; missing scope returns `403`.
