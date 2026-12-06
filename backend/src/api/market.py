"""Rate-limited market price and FX exchange rate endpoints."""

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from src import schemas
from src.core.rate_limit import limit_by_ip
from src.core.time import utcnow
from src.services import market

logger = logging.getLogger(__name__)
router = APIRouter(
    prefix="/market",
    tags=["Market"],
    dependencies=[Depends(limit_by_ip("market"))],
)


@router.get("/stock/{ticker}", response_model=schemas.StockPriceResponse)
def get_stock_price(ticker: str, region: str = "US") -> dict[str, Any]:
    """Fetch current quote and currency for a ticker symbol."""
    try:
        data = market.get_stock_data(ticker, region.upper())
        return {
            "ticker": data["symbol"],
            "price": data["price"],
            "currency": data["currency"],
        }
    except market.UpstreamUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Failed to fetch stock price for %s", ticker)
        raise HTTPException(
            status_code=500, detail="Failed to fetch stock price"
        ) from exc


@router.get("/rate", response_model=schemas.ExchangeRateResponse)
def get_exchange_rate(from_curr: str, to_curr: str) -> dict[str, Any]:
    """Fetch cross exchange rate between two supported currencies."""
    try:
        rate = market.get_exchange_rate(from_curr, to_curr)
        return {
            "from_currency": from_curr.upper(),
            "to_currency": to_curr.upper(),
            "rate": rate,
            "updated_at": utcnow(),
        }
    except market.UpstreamUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception(
            "Failed to fetch exchange rate %s -> %s", from_curr, to_curr
        )
        raise HTTPException(
            status_code=500, detail="Failed to fetch exchange rate"
        ) from exc
