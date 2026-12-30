# Market & FX Test Specification

- **Spec:** [market_and_fx_spec.md](./market_and_fx_spec.md)
- **Automated Test Suites:**
  - Backend: `backend/tests/test_market_service.py`, `backend/tests/test_snapshot_service.py`, `backend/tests/test_appsec.py`, `backend/tests/test_mcp_and_tokens.py`
  - Frontend: `frontend/src/app/core/store/market-rate-freshness.spec.ts`, `frontend/src/app/core/utils/currency-fx.utils.spec.ts`, `frontend/src/app/pages/dashboard/dashboard.spec.ts`

## 1. Happy Path

- **`T-01` (`R-03`, `R-06`) — Taiwan OTC `.TW -> .TWO` probing caches both request and resolved keys without tripping breaker** `[COVERED]` (`backend/tests/test_market_service.py`)
  - **Given:** A Taiwan OTC ticker (`region="TW"`) where `.TW` returns 404 and `.TWO` returns a valid quote.
  - **When:** Calling `GET /api/market/stock/{ticker}?region=TW` twice within `120s`.
  - **Then:** First call returns `200` with resolved `.TWO` ticker; second call hits `STOCK_REQ_*` cache with zero additional Yahoo calls; breaker failure count stays `0`.

- **`T-02` (`R-04`, `R-05`) — FX cross-rate resolution, USD triangulation, identity `1.0`, and `RMB -> CNY=X` alias via `GET /api/market/rate`** `[MISSING TEST]`
  - **Given:** Mocked `USD->TWD`, `USD->JPY`, and `CNY=X` rates.
  - **When:** Calling `GET /api/market/rate` for `USD->USD`, `JPY->TWD`, and `RMB->TWD`.
  - **Then:** Returns `200` with `"from"`, `"to"`, rounded `rate`, and `updated_at`; identity makes zero upstream calls; `RMB` queries `CNY=X`.

- **`T-03` (`R-03`) — `normalize_ticker` handles `JP` (`.T`) and already-suffixed `.TW`/`.TWO`/`.T` symbols** `[MISSING TEST]`
  - **Given:** Tickers `"7203"` (`JP`), `"7203.T"` (`JP`), `"2330.TW"` (`TW`), and `"00679B.TWO"` (`TW`).
  - **When:** Calling `normalize_ticker`.
  - **Then:** Produces `["7203.T"]`, `["7203.T"]`, `["2330.TW", "2330.TWO"]`, and `["00679B.TWO"]`.

- **`T-04` (`R-09`, `R-10`) — Frontend `MarketStore`/`RateStore` freshness tracking and `currency-fx.utils` multi-currency triangulation** `[COVERED]` (`market-rate-freshness.spec.ts`, `currency-fx.utils.spec.ts`)
  - **Given:** Equivalent/reordered symbol lists, fresh vs forced FX loads, and same-currency / foreign-to-base / cross-foreign conversion inputs.
  - **When:** Invoking `startTracking`, `refreshPricesAsync`, `loadRatesAsync`, `estimateSourceAmount`, `computeImpliedExchangeRate`, `extractTrackedSymbols`, and `extractForeignCurrencies`.
  - **Then:** `startTracking` deduplicates equivalent symbol sets; `lastSuccessAt` updates only on fresh success (never on cache hit or failure); conversions triangulate accurately via `baseCurrency`.

## 2. Edge Cases & Boundaries

- **`T-05` (`R-02`) — Non-finite, non-positive, boolean, and corrupted cached quotes/FX rejected** `[COVERED]` (`backend/tests/test_market_service.py`)
  - **Given:** Upstream or cached values of `NaN`, `Inf`, `-Inf`, `0`, `-10`, `True`, or blank `currency`.
  - **When:** Fetching quotes or FX rates.
  - **Then:** Rejected fail-closed (`ValueError`), and corrupted cache entries are ignored/refetched.

- **`T-06` (`R-05`) — FX transient failure retries 3x with capped backoff (`0.5s`, `1.0s`, cap `2.0s`); unsupported currency fails immediately** `[COVERED]` (`backend/tests/test_snapshot_service.py`)
  - **Given:** `ConnectionError` on first two FX attempts or an unsupported currency code (`"XXX"`).
  - **When:** Calling `market.get_exchange_rate`.
  - **Then:** Transient error sleeps `[0.5, 1.0]` before succeeding; unsupported currency raises `ValueError` immediately with zero retries.

- **`T-07` (`R-06`) — `TTLCache` concurrent eviction thread-safety and TTL expiration** `[COVERED]` (`backend/tests/test_appsec.py` covers concurrent thread-safety; TTL expiry deletion after `ttl_seconds` `[MISSING TEST]`)
  - **Given:** 8 concurrent threads writing beyond `max_size`, or an entry past `ttl_seconds`.
  - **When:** Reading and writing `TTLCache`.
  - **Then:** Size never exceeds `max_size` without race errors; expired entries return `None` and are evicted.

- **`T-08` (`R-05`) — `CircuitBreaker`/`UpstreamUnavailableError` re-export identity (`fastapi_core.resilience.circuit_breaker`, `5` failures / `30.0s` recovery), half-open single-probe concurrency, probe failure re-open, and `abort_probe()`** `[COVERED]` (`backend/tests/test_market_service.py` covers `test_market_circuit_breaker_reexports_fastapi_core_and_preserves_threshold`; `backend/tests/test_appsec.py` covers open/recovery/close; half-open concurrent rejection & re-open `[MISSING TEST]`)
  - **Given:** `market.CircuitBreaker` / `market.UpstreamUnavailableError` and `_yfinance_breaker`, or an open breaker whose `30s` recovery window has elapsed with one probe in flight.
  - **When:** Checking class identity and `_yfinance_breaker` thresholds, or invoking `before_call()` concurrently / failing the in-flight probe.
  - **Then:** `market.CircuitBreaker` and `market.UpstreamUnavailableError` are the exact `fastapi_core.resilience.circuit_breaker` classes with `failure_threshold=5` and `recovery_sec=30.0`; concurrent callers fail fast with `UpstreamUnavailableError`; probe failure immediately re-opens the breaker for `30s`.

- **`T-09` (`R-09`) — Frontend `RateStore.loadRate` 30-min TTL expiry and `MarketStore` partial batch failure / background error suppression** `[MISSING TEST]`
  - **Given:** Cached FX entry older than `30 min`, or `MarketService.fetchBatchPrices` returning 1 valid quote and 1 failed quote in foreground vs background poll.
  - **When:** Calling `RateStore.loadRate` or `MarketStore` poll/refresh.
  - **Then:** Expired FX entry refetches; background poll suppresses `error` while preserving prior cached quotes.

## 3. Failure Modes & Security

- **`T-10` (`R-05`) — Upstream outage across all candidates trips `CircuitBreaker` at 5 failures and returns `503`** `[COVERED]` (`backend/tests/test_market_service.py`)
  - **Given:** 5 consecutive upstream timeouts across `.TW`/`.TWO` candidates.
  - **When:** Making a 6th request to `GET /api/market/stock/{ticker}`.
  - **Then:** Each multi-candidate outage counts as 1 failure; 6th request fails fast with `503` without invoking `yfinance`.

- **`T-11` (`R-07`) — Market IP rate limiting (`429` + `Retry-After`), spoofed `X-Forwarded-For` immunity, strict headers, and `500` sanitization** `[COVERED]` (`backend/tests/test_appsec.py` for `/api/market/stock/*`; `/api/market/rate` HTTP `400`/`422`/`429`/`500`/`503` `[MISSING TEST]`)
  - **Given:** `PROD` rate limiting enabled with `trusted_proxy_hops=0`, spoofed `X-Forwarded-For`, or an unexpected runtime exception.
  - **When:** Exceeding `120/min` or triggering an unexpected error on `/api/market/*`.
  - **Then:** Returns `429` with `Retry-After` despite spoofed header, `500` returns sanitized generic `detail`, and responses carry strict CSP + `Cache-Control: no-store`.

- **`T-12` (`R-08`) — External website URL sanitization, `build_logo_url`, `get_stock_profile` non-throwing fallback, and log token redaction** `[COVERED]` (`backend/tests/test_appsec.py` covers `sanitize_external_http_url` and `SecretRedactionFilter`; `build_logo_url` & `get_stock_profile` `[MISSING TEST]`)
  - **Given:** Malicious URLs (`javascript:`, userinfo, control chars), valid `https://www.apple.com` with/without `LOGO_DEV_TOKEN`, and open breaker during `get_stock_profile`.
  - **When:** Calling URL/profile helpers and logging a `logo.dev?token=...` URL.
  - **Then:** Unsafe URLs return `None`; `build_logo_url` strips `www.`; `get_stock_profile` returns `None` fields without raising; logs redact `token=...`.

- **`T-13` (`R-01`, `R-10`) — Frontend fail-closed FX conversion and Dashboard stale/missing-FX retry banners** `[COVERED]` (`currency-fx.utils.spec.ts`, `dashboard.spec.ts`)
  - **Given:** Missing, zero, negative, or `NaN` FX rates, or failed `refreshPricesAsync`.
  - **When:** Calling `estimateSourceAmount` or rendering `DashboardComponent`.
  - **Then:** `estimateSourceAmount` returns `null`; Dashboard excludes missing-FX assets from `totalWealth` and displays the alert banner with a working retry button.
