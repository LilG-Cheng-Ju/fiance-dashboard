"""External market quote, company logo, and FX rate lookup service."""

import time
from collections.abc import Callable
from typing import Any
from urllib.parse import urlparse

import yfinance as yf

from src.config.settings import get_settings
from src.utils import TTLCache

DEFAULT_MAX_RETRY_ATTEMPTS = 3
DEFAULT_INITIAL_BACKOFF_SECONDS = 0.5
DEFAULT_MAX_BACKOFF_SECONDS = 2.0
DEFAULT_BACKOFF_FACTOR = 2.0

_sleep: Callable[[float], None] = time.sleep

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

stock_cache = TTLCache(ttl_seconds=60)
rate_cache = TTLCache(ttl_seconds=300)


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


def get_stock_data(ticker: str, region: str = "US") -> dict[str, Any]:
    """Fetch stock price and currency for a ticker and region."""
    tickers_to_try = normalize_ticker(ticker, region)

    for symbol in tickers_to_try:
        try:
            cached_data = stock_cache.get(f"STOCK_{symbol}")
            if isinstance(cached_data, dict):
                return cached_data

            stock = yf.Ticker(symbol)
            price = stock.fast_info.last_price
            currency = stock.fast_info.currency

            if price and currency:
                result_data: dict[str, Any] = {
                    "symbol": symbol,
                    "price": price,
                    "currency": currency,
                }
                stock_cache.set(f"STOCK_{symbol}", result_data)
                return result_data
        except Exception:
            continue

    raise ValueError(f"Stock not found: {ticker} (region: {region})")


def build_logo_url(website: str) -> str | None:
    """Build a logo.dev URL for a company website when a token is configured."""
    domain = urlparse(website).netloc.replace("www.", "")
    token = get_settings().logo_dev_token
    if token is None or not domain:
        return None
    return f"https://img.logo.dev/{domain}?token={token.get_secret_value()}"


def get_stock_profile(ticker: str, region: str = "US") -> dict[str, str | None]:
    """Fetch company website and logo URL metadata from Yahoo Finance."""
    tickers_to_try = normalize_ticker(ticker, region)

    for symbol in tickers_to_try:
        try:
            stock = yf.Ticker(symbol)
            info = stock.get_info()
            website = info.get("website") if isinstance(info, dict) else None
            if not isinstance(website, str) or not website:
                continue

            logo_url = build_logo_url(website)
            return {"symbol": symbol, "website": website, "logo_url": logo_url}
        except Exception:
            continue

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
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("Exchange rate lookup failed") from exc


def _fetch_yahoo_currency(currency: str) -> float:
    """Fetch USD to target currency exchange rate from Yahoo Finance."""
    symbol = "CNY=X" if currency == "RMB" else f"{currency}=X"

    cached_price = rate_cache.get(f"RATE_{symbol}")
    if isinstance(cached_price, (int, float)):
        return float(cached_price)

    def _fetch_once() -> float:
        ticker = yf.Ticker(symbol)
        price = ticker.fast_info.last_price
        if not price or price <= 0:
            raise ValueError(f"Exchange rate not found on Yahoo Finance: {symbol}")
        return float(price)

    rate = _retry_with_backoff(_fetch_once)
    rate_cache.set(f"RATE_{symbol}", rate)
    return rate
