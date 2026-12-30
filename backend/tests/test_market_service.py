"""Regression tests for market quote caching, suffix probing, and circuit breaker."""

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from src.config.settings import Settings
from src.services import market


class _HttpNotFoundError(Exception):
    """Simulated upstream HTTP 404 exception carrying response.status_code."""

    def __init__(self, symbol: str) -> None:
        self.response = SimpleNamespace(status_code=404)
        super().__init__(f"HTTP Error 404: Quote not found for symbol: {symbol}")


class _FakeFastInfo:
    def __init__(self, last_price: float, currency: str) -> None:
        self.last_price = last_price
        self.currency = currency


def test_tw_otc_stock_hits_request_cache_without_tripping_breaker(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    market.stock_cache.clear()
    called_symbols: list[str] = []

    otc_quotes: dict[str, tuple[float, str]] = {
        "00679B.TWO": (29.85, "TWD"),
        "8099.TWO": (48.2, "TWD"),
        "8001.TWO": (10.0, "TWD"),
        "8002.TWO": (11.0, "TWD"),
        "8003.TWO": (12.0, "TWD"),
        "8004.TWO": (13.0, "TWD"),
        "8005.TWO": (14.0, "TWD"),
        "8006.TWO": (15.0, "TWD"),
        "2330.TW": (1050.0, "TWD"),
    }

    class _FakeTicker:
        def __init__(self, symbol: str) -> None:
            called_symbols.append(symbol)
            self._symbol = symbol

        @property
        def fast_info(self) -> _FakeFastInfo:
            if self._symbol in otc_quotes:
                price, currency = otc_quotes[self._symbol]
                return _FakeFastInfo(price, currency)
            raise _HttpNotFoundError(self._symbol)

    monkeypatch.setattr(market.yf, "Ticker", _FakeTicker)

    try:
        first_quote = market.get_stock_data("00679B", "TW")
        assert first_quote == {
            "symbol": "00679B.TWO",
            "price": 29.85,
            "currency": "TWD",
        }
        assert called_symbols == ["00679B.TW", "00679B.TWO"]
        assert market._yfinance_breaker.failure_count == 0
        assert market._yfinance_breaker.state == "closed"

        # Second lookup with bare ticker hits STOCK_REQ_TW_00679B without Yahoo calls.
        called_symbols.clear()
        cached_quote = market.get_stock_data("00679B", "TW")
        assert cached_quote == first_quote
        assert called_symbols == []

        # Lookup with resolved .TWO suffix hits STOCK_00679B.TWO without Yahoo calls.
        suffix_cached = market.get_stock_data("00679B.TWO", "TW")
        assert suffix_cached == first_quote
        assert called_symbols == []

        # Repeated OTC probe misses and missing tickers keep breaker closed.
        for otc_code in ("8099", "8001", "8002", "8003", "8004", "8005", "8006"):
            quote = market.get_stock_data(otc_code, "TW")
            assert quote["symbol"] == f"{otc_code}.TWO"

        for missing_idx in range(market.CIRCUIT_BREAKER_FAILURE_THRESHOLD + 2):
            missing_resp = client.get(f"/api/market/stock/NOPE{missing_idx}?region=TW")
            assert missing_resp.status_code == 404

        assert market._yfinance_breaker.failure_count == 0
        assert market._yfinance_breaker.state == "closed"

        listed_resp = client.get("/api/market/stock/2330?region=TW")
        assert listed_resp.status_code == 200
        assert listed_resp.json()["ticker"] == "2330.TW"
    finally:
        market.stock_cache.clear()


def test_upstream_outage_across_all_candidates_records_single_failure_and_trips_breaker(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    market.stock_cache.clear()
    called_symbols: list[str] = []

    class _TimeoutTicker:
        def __init__(self, symbol: str) -> None:
            called_symbols.append(symbol)

        @property
        def fast_info(self) -> _FakeFastInfo:
            raise TimeoutError("upstream timeout")

    monkeypatch.setattr(market.yf, "Ticker", _TimeoutTicker)

    try:
        # TW lookup tries .TW and .TWO; total failure records only 1 breaker failure.
        with pytest.raises(ValueError):
            market.get_stock_data("2330", "TW")
        assert called_symbols == ["2330.TW", "2330.TWO"]
        assert market._yfinance_breaker.failure_count == 1
        assert market._yfinance_breaker.state == "closed"

        for _ in range(market.CIRCUIT_BREAKER_FAILURE_THRESHOLD - 1):
            with pytest.raises(ValueError):
                market.get_stock_data("2330", "TW")

        assert market._yfinance_breaker.state == "open"

        called_symbols.clear()
        blocked_resp = client.get("/api/market/stock/AAPL?region=US")
        assert blocked_resp.status_code == 503
        assert called_symbols == []
    finally:
        market.stock_cache.clear()


def test_market_service_tuning_defaults() -> None:
    assert Settings().rate_limit_market_per_min == 120
    assert market.stock_cache.ttl_seconds == 120
    assert market._executor._max_workers == 8


def test_market_circuit_breaker_reexports_fastapi_core_and_preserves_threshold() -> (
    None
):
    from fastapi_core.resilience.circuit_breaker import (
        CircuitBreaker as CoreCircuitBreaker,
    )
    from fastapi_core.resilience.circuit_breaker import (
        UpstreamUnavailableError as CoreUpstreamUnavailableError,
    )

    assert market.CircuitBreaker is CoreCircuitBreaker
    assert market.UpstreamUnavailableError is CoreUpstreamUnavailableError
    assert market.CIRCUIT_BREAKER_FAILURE_THRESHOLD == 5
    assert market.CIRCUIT_BREAKER_RECOVERY_SEC == 30.0
    assert market._yfinance_breaker.failure_threshold == 5
    assert market._yfinance_breaker.recovery_sec == 30.0


def test_invalid_non_finite_or_non_positive_quotes_and_fx_rejected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    market.stock_cache.clear()
    market.rate_cache.clear()

    class _BadFastInfo:
        def __init__(self, last_price: object, currency: str = "USD") -> None:
            self.last_price = last_price
            self.currency = currency

    for bad_price in (
        float("nan"),
        float("inf"),
        float("-inf"),
        -10.0,
        0.0,
        True,
    ):
        class _BadTicker:
            def __init__(self, _symbol: str, p: object = bad_price) -> None:
                self.fast_info = _BadFastInfo(p)

        monkeypatch.setattr(market.yf, "Ticker", _BadTicker)
        with pytest.raises(ValueError):
            market.get_stock_data("AAPL", "US")

        market.rate_cache.clear()
        market.reset_market_circuit_breakers()
        with pytest.raises(ValueError):
            market.get_exchange_rate("USD", "TWD")

    # Corrupted cache entries are ignored cleanly rather than returned.
    market.rate_cache.set("RATE_TWD=X", float("nan"))

    class _GoodTicker:
        def __init__(self, _symbol: str) -> None:
            self.fast_info = _BadFastInfo(31.25, "TWD")

    monkeypatch.setattr(market.yf, "Ticker", _GoodTicker)
    market.reset_market_circuit_breakers()
    assert market.get_exchange_rate("USD", "TWD") == 31.25

    for bad_cached in (
        {"symbol": "AAPL", "price": float("nan"), "currency": "USD"},
        {"symbol": "AAPL", "price": float("inf"), "currency": "USD"},
        {"symbol": "AAPL", "price": True, "currency": "USD"},
        {"symbol": "AAPL", "price": -5.0, "currency": "USD"},
        {"symbol": "AAPL", "price": 0.0, "currency": "USD"},
        {"symbol": "AAPL", "price": 150.0, "currency": "   "},
    ):
        market.stock_cache.clear()
        market.stock_cache.set("STOCK_REQ_US_AAPL", bad_cached)
        market.stock_cache.set("STOCK_AAPL", bad_cached)

        class _GoodStockTicker:
            def __init__(self, _symbol: str) -> None:
                self.fast_info = _BadFastInfo(210.5, "USD")

        monkeypatch.setattr(market.yf, "Ticker", _GoodStockTicker)
        market.reset_market_circuit_breakers()
        assert market.get_stock_data("AAPL", "US") == {
            "symbol": "AAPL",
            "price": 210.5,
            "currency": "USD",
        }

    market.stock_cache.clear()
    market.rate_cache.clear()
