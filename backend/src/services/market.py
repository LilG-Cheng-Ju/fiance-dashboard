"""External market quote, company logo, and FX rate lookup service."""

import math
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeoutError
from typing import Any, Literal, TypeGuard
from urllib.parse import urlparse

import yfinance as yf
from yfinance import exceptions as yf_exceptions

from src.config.settings import get_settings
from src.utils import TTLCache

DEFAULT_MAX_RETRY_ATTEMPTS = 3
DEFAULT_INITIAL_BACKOFF_SECONDS = 0.5
DEFAULT_MAX_BACKOFF_SECONDS = 2.0
DEFAULT_BACKOFF_FACTOR = 2.0
YFINANCE_CALL_TIMEOUT_SEC = 10.0
CIRCUIT_BREAKER_FAILURE_THRESHOLD = 5
CIRCUIT_BREAKER_RECOVERY_SEC = 30.0

_sleep: Callable[[float], None] = time.sleep
_executor = ThreadPoolExecutor(max_workers=8, thread_name_prefix="yfinance")

SUPPORTED_CURRENCIES: set[str] = {
    "TWD",
    "JPY",
    "SGD",
    "USD",
    "KRW",
    "CNY",
    "RMB",
    "EUR",
    "GBP",
    "AUD",
    "CAD",
}

stock_cache = TTLCache(ttl_seconds=120)
rate_cache = TTLCache(ttl_seconds=300)


class UpstreamUnavailableError(RuntimeError):
    """Raised when an external market upstream circuit breaker is open."""

    def __init__(self, upstream: str) -> None:
        self.upstream = upstream
        super().__init__(f"Upstream '{upstream}' is temporarily unavailable")


class CircuitBreaker:
    """Thread-safe consecutive-failure circuit breaker using a monotonic clock."""

    def __init__(
        self,
        name: str,
        failure_threshold: int = CIRCUIT_BREAKER_FAILURE_THRESHOLD,
        recovery_sec: float = CIRCUIT_BREAKER_RECOVERY_SEC,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self.name = name
        self.failure_threshold = failure_threshold
        self.recovery_sec = recovery_sec
        self._clock = clock
        self._lock = threading.Lock()
        self.state: Literal["closed", "open", "half_open"] = "closed"
        self.failure_count = 0
        self._opened_at: float | None = None
        self._half_open_probe_in_flight = False

    def _now(self) -> float:
        return self._clock() if self._clock is not None else time.monotonic()

    def before_call(self) -> None:
        """Fail fast while open, allowing one half-open probe after recovery."""
        with self._lock:
            if self.state == "half_open":
                if self._half_open_probe_in_flight:
                    raise UpstreamUnavailableError(self.name)
                self._half_open_probe_in_flight = True
                return
            if self.state != "open":
                return
            if (
                self._opened_at is not None
                and self._now() - self._opened_at >= self.recovery_sec
            ):
                self.state = "half_open"
                self._half_open_probe_in_flight = True
                return
            raise UpstreamUnavailableError(self.name)

    def record_success(self) -> None:
        """Reset consecutive failure count and close the circuit."""
        with self._lock:
            self.failure_count = 0
            self._opened_at = None
            self._half_open_probe_in_flight = False
            self.state = "closed"

    def record_failure(self) -> None:
        """Increment failure count and trip the circuit when threshold is reached."""
        with self._lock:
            self._half_open_probe_in_flight = False
            if self.state == "half_open":
                self.state = "open"
                self._opened_at = self._now()
                self.failure_count = self.failure_threshold
                return
            self.failure_count += 1
            if self.failure_count >= self.failure_threshold:
                self.state = "open"
                self._opened_at = self._now()

    def abort_probe(self) -> None:
        """Release the half-open probe slot if a probe does not settle."""
        with self._lock:
            self._half_open_probe_in_flight = False

    def reset(self) -> None:
        """Reset breaker state back to closed (intended for test cleanup)."""
        with self._lock:
            self.state = "closed"
            self.failure_count = 0
            self._opened_at = None
            self._half_open_probe_in_flight = False


_yfinance_breaker = CircuitBreaker("yfinance")


def reset_market_circuit_breakers() -> None:
    """Reset process-local market circuit breakers (intended for tests)."""
    _yfinance_breaker.reset()


def _run_with_timeout[T](
    operation: Callable[[], T],
    timeout_sec: float = YFINANCE_CALL_TIMEOUT_SEC,
) -> T:
    """Execute a blocking upstream call under a bounded wall-clock timeout."""
    future = _executor.submit(operation)
    try:
        return future.result(timeout=timeout_sec)
    except FuturesTimeoutError as exc:
        future.cancel()
        raise TimeoutError(f"Upstream call timed out after {timeout_sec}s") from exc


def sanitize_external_http_url(url: str | None) -> str | None:
    """Allow only clean http(s) URLs without embedded credentials or control chars."""
    if not isinstance(url, str):
        return None
    stripped = url.strip()
    if not stripped or any(ch.isspace() or ord(ch) < 32 for ch in stripped):
        return None

    parsed = urlparse(stripped)
    if parsed.scheme.lower() not in {"http", "https"}:
        return None
    if not parsed.netloc or parsed.username is not None or parsed.password is not None:
        return None
    if not parsed.hostname:
        return None
    return stripped


def _retry_with_backoff[T](
    operation: Callable[[], T],
    *,
    max_attempts: int = DEFAULT_MAX_RETRY_ATTEMPTS,
    initial_delay: float = DEFAULT_INITIAL_BACKOFF_SECONDS,
    max_delay: float = DEFAULT_MAX_BACKOFF_SECONDS,
    backoff_factor: float = DEFAULT_BACKOFF_FACTOR,
    sleep_fn: Callable[[float], None] | None = None,
) -> T:
    """Retry a callable with bounded exponential backoff on transient failures."""
    safe_attempts = max(1, max_attempts)
    delay_fn = sleep_fn or _sleep

    for attempt in range(1, safe_attempts + 1):
        try:
            return operation()
        except Exception:
            if attempt >= safe_attempts:
                raise
            delay = min(
                initial_delay * (backoff_factor ** (attempt - 1)),
                max_delay,
            )
            delay_fn(delay)

    raise RuntimeError("Unreachable retry exhaustion")


def normalize_ticker(ticker: str, region: str = "US") -> list[str]:
    """Expand a stock ticker into Yahoo Finance symbols for the target region."""
    normalized = ticker.upper().strip()
    target_ticker = normalized

    if region == "TW":
        if not (normalized.endswith(".TW") or normalized.endswith(".TWO")):
            target_ticker = f"{normalized}.TW"
    elif region == "JP" and not normalized.endswith(".T"):
        target_ticker = f"{normalized}.T"

    tickers_to_try = [target_ticker]
    if region == "TW" and target_ticker.endswith(".TW"):
        tickers_to_try.append(target_ticker.replace(".TW", ".TWO"))

    return tickers_to_try


def _is_not_found_error(exc: Exception) -> bool:
    """Classify missing-ticker/404 exceptions separately from upstream outages."""
    if isinstance(exc, (TimeoutError, ConnectionError, OSError)):
        return False
    if isinstance(exc, yf_exceptions.YFRateLimitError):
        return False

    response = getattr(exc, "response", None)
    status_code = getattr(response, "status_code", None)
    if isinstance(status_code, int):
        return status_code == 404

    code = getattr(exc, "code", None)
    if isinstance(code, int):
        return code == 404

    if isinstance(
        exc,
        (
            KeyError,
            ValueError,
            AttributeError,
            yf_exceptions.YFTickerMissingError,
            yf_exceptions.YFPricesMissingError,
        ),
    ):
        return True

    msg = str(exc).lower()
    if any(token in msg for token in ("429", "rate limit", "too many requests")):
        return False
    return any(
        token in msg
        for token in (
            "404",
            "not found",
            "no data found",
            "possibly delisted",
            "no price data found",
        )
    )


def _is_valid_positive_price(value: Any) -> TypeGuard[int | float]:
    """Return True if value is a finite positive int or float (excluding bool)."""
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
        and value > 0
    )


def _is_valid_stock_payload(data: Any) -> TypeGuard[dict[str, Any]]:
    """Return True if data is a cached stock dict with valid price and currency."""
    if not isinstance(data, dict):
        return False
    currency = data.get("currency")
    return (
        _is_valid_positive_price(data.get("price"))
        and isinstance(currency, str)
        and bool(currency.strip())
    )


def get_stock_data(ticker: str, region: str = "US") -> dict[str, Any]:
    """Fetch stock price and currency for a ticker and region."""
    normalized_region = region.upper().strip()
    normalized_ticker = ticker.upper().strip()
    request_cache_key = f"STOCK_REQ_{normalized_region}_{normalized_ticker}"

    cached_request = stock_cache.get(request_cache_key)
    if _is_valid_stock_payload(cached_request):
        return cached_request

    tickers_to_try = normalize_ticker(normalized_ticker, normalized_region)

    for symbol in tickers_to_try:
        cached_data = stock_cache.get(f"STOCK_{symbol}")
        if _is_valid_stock_payload(cached_data):
            stock_cache.set(request_cache_key, cached_data)
            return cached_data

    # Acquire a single breaker slot per lookup so suffix probing (.TW -> .TWO)
    # neither self-rejects in half-open state nor counts normal misses as outages.
    _yfinance_breaker.before_call()
    settled = False
    upstream_failures = 0
    try:
        for symbol in tickers_to_try:
            try:

                def _fetch_quote(sym: str = symbol) -> tuple[Any, Any]:
                    stock = yf.Ticker(sym)
                    return stock.fast_info.last_price, stock.fast_info.currency

                price, currency = _run_with_timeout(_fetch_quote)
                if (
                    _is_valid_positive_price(price)
                    and isinstance(currency, str)
                    and currency.strip()
                ):
                    _yfinance_breaker.record_success()
                    settled = True
                    result_data: dict[str, Any] = {
                        "symbol": symbol,
                        "price": float(price),
                        "currency": currency,
                    }
                    stock_cache.set(request_cache_key, result_data)
                    stock_cache.set(f"STOCK_{symbol}", result_data)
                    return result_data
            except Exception as exc:
                if not _is_not_found_error(exc):
                    upstream_failures += 1
                continue

        if upstream_failures == len(tickers_to_try):
            _yfinance_breaker.record_failure()
        else:
            _yfinance_breaker.record_success()
        settled = True
    finally:
        if not settled:
            _yfinance_breaker.abort_probe()

    raise ValueError(f"Stock not found: {ticker} (region: {region})")


def build_logo_url(website: str) -> str | None:
    """Build a logo.dev URL for a validated http(s) website when token is configured."""
    safe_website = sanitize_external_http_url(website)
    if safe_website is None:
        return None
    hostname = (urlparse(safe_website).hostname or "").removeprefix("www.")
    token = get_settings().logo_dev_token
    if token is None or not hostname:
        return None
    return f"https://img.logo.dev/{hostname}?token={token.get_secret_value()}"


def get_stock_profile(ticker: str, region: str = "US") -> dict[str, str | None]:
    """Fetch company website and logo URL metadata from Yahoo Finance."""
    tickers_to_try = normalize_ticker(ticker, region)

    try:
        _yfinance_breaker.before_call()
    except UpstreamUnavailableError:
        return {"symbol": ticker, "website": None, "logo_url": None}

    settled = False
    upstream_failures = 0
    try:
        for symbol in tickers_to_try:
            try:

                def _fetch_info(sym: str = symbol) -> Any:
                    return yf.Ticker(sym).get_info()

                info = _run_with_timeout(_fetch_info)
                raw_website = info.get("website") if isinstance(info, dict) else None
                website = sanitize_external_http_url(
                    raw_website if isinstance(raw_website, str) else None
                )
                if website is None:
                    continue

                _yfinance_breaker.record_success()
                settled = True
                logo_url = build_logo_url(website)
                return {"symbol": symbol, "website": website, "logo_url": logo_url}
            except Exception as exc:
                if not _is_not_found_error(exc):
                    upstream_failures += 1
                continue

        if upstream_failures == len(tickers_to_try):
            _yfinance_breaker.record_failure()
        else:
            _yfinance_breaker.record_success()
        settled = True
    finally:
        if not settled:
            _yfinance_breaker.abort_probe()

    return {"symbol": ticker, "website": None, "logo_url": None}


def get_exchange_rate(from_curr: str, to_curr: str) -> float:
    """Calculate cross exchange rate via USD and round to 4 decimal places."""
    from_code = from_curr.upper()
    to_code = to_curr.upper()

    if from_code not in SUPPORTED_CURRENCIES:
        raise ValueError(f"Unsupported currency: {from_code}")
    if to_code not in SUPPORTED_CURRENCIES:
        raise ValueError(f"Unsupported currency: {to_code}")

    if from_code == to_code:
        return 1.0

    try:
        usd_to_from = 1.0 if from_code == "USD" else _fetch_yahoo_currency(from_code)
        usd_to_to = 1.0 if to_code == "USD" else _fetch_yahoo_currency(to_code)
        return round(usd_to_to / usd_to_from, 4)
    except (ValueError, UpstreamUnavailableError):
        raise
    except Exception as exc:
        raise ValueError("Exchange rate lookup failed") from exc


def _fetch_yahoo_currency(currency: str) -> float:
    """Fetch USD to target currency exchange rate from Yahoo Finance."""
    symbol = "CNY=X" if currency == "RMB" else f"{currency}=X"

    cached_price = rate_cache.get(f"RATE_{symbol}")
    if _is_valid_positive_price(cached_price):
        return float(cached_price)

    _yfinance_breaker.before_call()
    settled = False

    def _fetch_once() -> float:
        def _query_yf() -> Any:
            ticker = yf.Ticker(symbol)
            return ticker.fast_info.last_price

        price = _run_with_timeout(_query_yf)
        if not _is_valid_positive_price(price):
            raise ValueError(f"Exchange rate not found on Yahoo Finance: {symbol}")
        return float(price)

    try:
        rate = _retry_with_backoff(_fetch_once)
        _yfinance_breaker.record_success()
        settled = True
        rate_cache.set(f"RATE_{symbol}", rate)
        return rate
    except Exception:
        _yfinance_breaker.record_failure()
        settled = True
        raise
    finally:
        if not settled:
            _yfinance_breaker.abort_probe()
