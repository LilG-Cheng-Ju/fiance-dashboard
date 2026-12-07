"""Decimal conversion and fixed-precision quantization helpers for ledger math."""

import math
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

ZERO = Decimal("0")
ONE = Decimal("1")
QTY_EPSILON = Decimal("0.000001")
AMOUNT_QUANT = Decimal("0.0001")
RATE_QTY_QUANT = Decimal("0.00000001")

DecimalInput = Decimal | int | float | str


def to_decimal(
    value: DecimalInput | None,
    *,
    default: Decimal = ZERO,
) -> Decimal:
    """Convert a numeric input to a finite Decimal, rejecting NaN/Inf/bool."""
    if value is None:
        return default
    if isinstance(value, bool):
        raise ValueError("Boolean value is not a valid Decimal")

    if isinstance(value, Decimal):
        dec = value
    elif isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("Numeric value must be finite")
        dec = Decimal(str(value))
    elif isinstance(value, int):
        dec = Decimal(value)
    elif isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Empty string is not a valid Decimal")
        try:
            dec = Decimal(cleaned)
        except InvalidOperation as exc:
            raise ValueError(f"Invalid decimal string: {value!r}") from exc
    else:
        raise TypeError(f"Unsupported decimal input type: {type(value).__name__}")

    if not dec.is_finite():
        raise ValueError("Numeric value must be finite")
    return dec


def to_optional_decimal(value: DecimalInput | None) -> Decimal | None:
    """Convert an optional numeric input to a finite Decimal or None."""
    if value is None:
        return None
    return to_decimal(value)


def quantize_amount(value: Decimal) -> Decimal:
    """Quantize a monetary amount to 4 decimal places using ROUND_HALF_UP."""
    return value.quantize(AMOUNT_QUANT, rounding=ROUND_HALF_UP)


def quantize_rate_qty(value: Decimal) -> Decimal:
    """Quantize a quantity, price, or FX rate to 8 decimal places."""
    return value.quantize(RATE_QTY_QUANT, rounding=ROUND_HALF_UP)
