# Market & FX Specification

- **Status:** `Draft (Reverse-Engineered As-Is)`
- **Test Spec:** [market_and_fx_test.md](./market_and_fx_test.md)
- **Last Updated:** `2026-12-29`

## 1. Goal & Scope
- **Goal:** Resolve live equity/crypto/gold quotes and multi-currency exchange rates from `yfinance` with strict fail-closed validation, bounded resilience, TTL caching, and deterministic client-side freshness tracking.
- **In Scope:**
  - Public IP-rate-limited REST endpoints `GET /api/market/stock/{ticker}` and `GET /api/market/rate`.
  - `backend/src/services/market.py`: ticker normalization, `yfinance` timeout executor, shared `CircuitBreaker`, FX capped-backoff retry, `TTLCache`, and `sanitize_external_http_url` / `build_logo_url` / `get_stock_profile` for logo enrichment.
  - Frontend `MarketService`, `RateService`, `MarketStore`, `RateStore` freshness/staleness contracts, `currency.config.ts`, and `currency-fx.utils.ts` multi-currency triangulation.
- **Non-Goals (Out of Scope):**
  - How `SnapshotService` handles quote fallback vs FX abort during daily rollups (see [snapshots_and_analytics_spec.md](../snapshots_and_analytics/snapshots_and_analytics_spec.md)).
  - Portfolio PnL/ROI formulas consuming live prices and FX rates (see [assets_and_ledger_spec.md](../assets_and_ledger/assets_and_ledger_spec.md)).
  - MCP `get_stock_price` / `get_exchange_rate` transport and scope wiring (see [mcp_and_ops_spec.md](../mcp_and_ops/mcp_and_ops_spec.md)).

## 2. Business Rules & Invariants
- **R-01 (Fail-Closed FX — Zero Hardcoded Fallback Rates):** Neither backend nor frontend may substitute `1.0` or hardcoded static rates when an FX lookup fails. Backend `get_exchange_rate` rejects unsupported currencies and invalid/unavailable upstream rates with `ValueError` (`400`) or `UpstreamUnavailableError` (`503`). Frontend `estimateSourceAmount` returns `null` whenever any required rate is missing, `NaN`, `Inf`, or `<= 0`.
- **R-02 (Strict Quote & FX Value Validation):** Quotes and FX rates must be finite, strictly positive `int`/`float` values (rejecting `bool`, `NaN`, `Inf`, `<= 0`). Stock quotes additionally require a non-blank string `currency`. Corrupted cache entries failing validation are discarded and refetched.
- **R-03 (Ticker Normalization & Taiwan OTC Probing):** `normalize_ticker(ticker, region)` uppercases and strips `ticker`:
  - `region == "TW"`: appends `.TW` if neither `.TW` nor `.TWO` is present, and adds `.TWO` as a secondary probe candidate for `.TW` tickers.
  - `region == "JP"`: appends `.T` if absent.
  - All other regions (`US`, crypto pairs like `BTC-USD`, etc.): returns `[normalized]`.
- **R-04 (Supported Currencies & USD Triangulation):** Backend `SUPPORTED_CURRENCIES` permits `11` codes: `TWD, JPY, SGD, USD, KRW, CNY, RMB, EUR, GBP, AUD, CAD` (`RMB` maps to Yahoo symbol `CNY=X`; others map to `<CODE>=X`). Identity (`from_code == to_code`) returns `1.0` without network calls. Cross-rates triangulate via `USD`: `round(usd_to_to / usd_to_from, 4)`.
- **R-05 (Bounded Execution, Shared Circuit Breaker & FX Retries):**
  - Blocking `yfinance` calls execute in a shared `ThreadPoolExecutor(max_workers=8)` with `YFINANCE_CALL_TIMEOUT_SEC = 10.0`.
  - A shared thread-safe `CircuitBreaker("yfinance")` opens after `5` consecutive upstream failures and enters `half_open` after `30.0s` (permitting a single probe in flight; concurrent callers receive `UpstreamUnavailableError` -> HTTP `503`).
  - In `get_stock_data`: not-found/404/delisted ticker misses never trip the breaker; an outage across all candidates for one ticker records a single failure; invalid/missing prices returned without raising (`None`, `<= 0`, blank currency) leave `upstream_failures == 0` and call `record_success()` (resetting consecutive failure count).
  - In `get_exchange_rate`: FX lookups retry up to `3` attempts with capped exponential backoff (`0.5s`, `1.0s`, cap `2.0s`); non-positive/missing FX rates raise `ValueError` and call `record_failure()`; non-USD cross-pairs perform up to 2 sequential breaker-guarded calls. Stock quotes and profiles do not retry.
- **R-06 (Backend TTL Caching):** `TTLCache` (thread-safe, `max_size = 1000`, FIFO eviction on overflow, lazy monotonic expiry, no stale-while-revalidate):
  - `stock_cache`: `ttl_seconds = 120`, stores both `STOCK_REQ_{REGION}_{TICKER}` and `STOCK_{RESOLVED_SYMBOL}`.
  - `rate_cache`: `ttl_seconds = 300`, stores `RATE_{SYMBOL}`.
- **R-07 (Public Market Rate Limiting & Error Sanitization):** `/api/market/*` requires no user auth, applies router-level `limit_by_ip("market")` (`rate_limit_market_per_min = 120/min` in `PROD`, `429` + `Retry-After`), receives `Cache-Control: no-store` and strict CSP, and masks unexpected `500` exceptions with generic `detail` messages.
- **R-08 (External Website & Logo URL Safety):** `sanitize_external_http_url` permits only `http`/`https` URLs without control characters, internal whitespace, or embedded userinfo. `build_logo_url` strips leading `www.` and returns `https://img.logo.dev/{hostname}?token={LOGO_DEV_TOKEN}` (or `None` if token/hostname missing); `get_stock_profile` never raises on upstream/breaker failure (note: passes `region` to `normalize_ticker` without `.upper().strip()`).
- **R-09 (Frontend Freshness & Polling Semantics):**
  - `MarketStore.startTracking` deduplicates sorted unique `TICKER:REGION` signatures and polls every `120_000 ms` (`2 min`). `refreshPricesAsync()` updates `lastSuccessAt` only when `>= 1` quote succeeds, preserves `lastSuccessAt` on failure or empty symbol list, and suppresses `error` during background polling while surfacing `'無法取得市場報價'` on foreground refresh failure.
  - `RateStore` caches `${from}-${to}` pairs for `RATE_CACHE_DURATION_MS = 30 * 60 * 1000` (`30 min`). `loadRatesAsync` fetches via `Promise.allSettled`, persists fulfilled pairs, and updates `lastSuccessAt` only when `failedCount === 0` (preserving `lastSuccessAt` on cache hits or partial/full failure).
- **R-10 (Frontend Multi-Currency Triangulation):** `currency-fx.utils.ts` supports `estimateSourceAmount` (same-currency or triangulated via `baseCurrency`, fail-closed `null` on invalid/missing rates), `computeImpliedExchangeRate` (`sourceAmount / targetAmount`, `null` when currencies match or inputs invalid), `extractTrackedSymbols` (deduplicated `STOCK`/`CRYPTO`/`GOLD` with region fallback `USD->US, JPY->JP, TWD->TW`, default `'TW'`), and `extractForeignCurrencies` (distinct currencies `!= baseCurrency`).

## 3. Data Model & API Contract
- **Storage / Schema:** In-memory only (`TTLCache` on backend; SignalStore signals on frontend). No dedicated DB tables.
- **Interfaces / Endpoints:**
  | Endpoint / Method | Auth / Rate Limit | Input Contract | Success | Domain Errors |
  | :--- | :--- | :--- | :--- | :--- |
  | `GET /api/market/stock/{ticker}` | Public + IP `market` (`120/min` PROD) | Path `ticker: str`, Query `region: str = "US"` | `200 { ticker, price, currency }` | `404` (not found / invalid quote / pre-breaker failure), `429`, `500` (sanitized), `503` (breaker open) |
  | `GET /api/market/rate` | Public + IP `market` (`120/min` PROD) | Query `from_curr: str`, `to_curr: str` | `200 { from, to, rate, updated_at }` | `400` (unsupported currency / invalid FX / lookup failed), `422`, `429`, `500` (sanitized), `503` (breaker open) |
- **Cross-Domain Consumers:**
  - `SnapshotService` (`backend/src/services/snapshot_service.py`) calls `market.get_stock_data` (fallback to `average_cost`) and `market.get_exchange_rate` (fail-closed abort; see [snapshots_and_analytics_spec.md](../snapshots_and_analytics/snapshots_and_analytics_spec.md)).
  - `AssetService.fetch_and_update_logo` calls `market.get_stock_profile`.

## 4. Key User Flows & UI States
- **Dashboard Auto-Refresh & Retry Banner:** `DashboardComponent` subscribes tracked symbols and missing/expired foreign currencies. Any store error sets `isStale = true`; missing foreign FX rates populate `missingFxCurrencies`, render `.error-banner.stale-banner` (`role="alert"`) with a retry button (`refreshDashboard()` forcing asset + quote + FX reload), and display `'資料可能過期'` on `TotalWealthCard`.
- **Form FX Guard:** Asset and transaction forms display `'匯率暫無法取得'` and block cross-currency submission when required FX rates are unavailable.

## 5. Existing Context & Constraints
- Frontend `currency.config.ts` lists `10` currencies (`TWD, USD, JPY, SGD, KRW, CNY, EUR, GBP, AUD, CAD`), omitting `RMB`.
- `SecretRedactionFilter` in `backend/src/core/logging.py` redacts `token=...` query strings so `LOGO_DEV_TOKEN` never leaks to logs.

## 6. Open Questions (`[TBD]`)
- `[TBD]` **Public unauthenticated `/api/market/*`:** Unlike all other `/api/*` endpoints, `/api/market/stock/{ticker}` and `/api/market/rate` accept unauthenticated traffic (protected only by IP rate limiting). Confirm whether they should remain public.
- `[TBD]` **Pre-breaker upstream outages return `404` / `400` instead of `502`/`503`:** Until `5` consecutive failures open the circuit breaker, `yfinance` timeouts/outages raise `ValueError` mapped to `404` (stocks) or `400` (FX) rather than `502`/`503`. Additionally, `get_stock_data` calls `record_success()` when Yahoo returns an invalid/empty price without raising, resetting consecutive failure counts.
- `[TBD]` **Asymmetric retry & `get_exchange_rate` whitespace handling:** FX lookups retry `3x` with backoff while stock quotes have `0` retries; `get_exchange_rate` calls `.upper()` without `.strip()` (unlike `get_stock_data`).
- `[TBD]` **FX rounding precision & `RMB` mismatch:** `round(usd_to_to / usd_to_from, 4)` loses precision for low-unit currencies (e.g. `KRW->USD`); backend allows `RMB` while frontend `currency.config.ts` omits it; frontend `estimateSourceAmount` calls `Math.round(...)`, dropping cents on non-TWD/JPY accounts.
- `[TBD]` **`MarketStore` partial batch success vs `RateStore` all-or-nothing:** `MarketStore.refreshPricesAsync()` clears `error` and updates `lastSuccessAt` if even 1 of N symbols succeeds, whereas `RateStore.loadRatesAsync()` requires `failedCount === 0`.
- `[TBD]` **Unknown-currency region default & unencoded ticker path:** `extractTrackedSymbols` defaults non-`USD`/`JPY`/`TWD` assets without `meta_data.region` to `'TW'`; `MarketService` interpolates `${target.ticker}` without `encodeURIComponent`.
- `[TBD]` **No wall-clock staleness check & `TTLCache` FIFO eviction:** Dashboard `isStale` only flips on errors or missing FX, never purely from elapsed time; `TTLCache` evicts oldest inserted key rather than sweeping expired entries first.
