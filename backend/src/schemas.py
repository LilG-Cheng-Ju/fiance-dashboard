"""Pydantic v2 request and response schemas."""

import math
import re
from datetime import date, datetime
from typing import Any

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)

from src import models
from src.core.time import ensure_utc, utcnow
from src.dependencies.auth import ALL_SCOPES

_ISO_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")


def _normalize_optional_datetime(value: datetime | None) -> datetime | None:
    if value is not None:
        return ensure_utc(value)
    return None


def _require_finite_float(
    value: float | None, field_name: str
) -> float | None:
    if value is None:
        return None
    if not math.isfinite(value):
        raise ValueError(f"{field_name} must be a finite number")
    return value


def _validate_currency_code(value: Any, *, allow_none: bool = False) -> Any:
    if value is None:
        if allow_none:
            return None
        raise ValueError("Currency code is required")
    if isinstance(value, str):
        cleaned = value.strip().upper()
        if not cleaned and allow_none:
            return None
        if not _ISO_CURRENCY_RE.fullmatch(cleaned):
            raise ValueError("Currency must be a 3-letter ISO-4217 code")
        return cleaned
    return value


class TransactionCreate(BaseModel):
    """Request payload for recording a new asset transaction."""

    asset_id: int
    transaction_type: models.TransactionType
    amount: float = Field(
        ..., description="Total amount change (negative for buy, positive for sell)"
    )
    quantity_change: float = Field(
        0.0, description="Quantity change (positive for buy, negative for sell)"
    )
    price_at_transaction: float | None = None
    transaction_date: datetime | None = Field(
        default=None,
        description="Optional override timestamp for the transaction.",
    )
    exchange_rate: float | None = Field(
        default=None, description="Exchange rate at transaction"
    )
    source_amount: float | None = Field(
        None,
        description=(
            "Actual transfer amount in linked account currency (or base currency cost)"
        ),
    )
    source_currency: str | None = Field(
        None, description="Source currency code (e.g., TWD)"
    )
    source_asset_id: int | None = Field(
        None,
        description=(
            "ID of linked asset (deducted on BUY/DEPOSIT, credited on SELL/WITHDRAW)"
        ),
    )
    note: str | None = None
    related_transaction_id: int | None = None

    @field_validator("transaction_date")
    @classmethod
    def _normalize_transaction_date(cls, value: datetime | None) -> datetime | None:
        return _normalize_optional_datetime(value)

    @field_validator(
        "amount",
        "quantity_change",
        "price_at_transaction",
        "exchange_rate",
        "source_amount",
    )
    @classmethod
    def _validate_finite_numbers(
        cls, value: float | None, info: ValidationInfo
    ) -> float | None:
        checked = _require_finite_float(value, info.field_name or "value")
        if info.field_name == "exchange_rate" and checked is not None and checked <= 0:
            raise ValueError("exchange_rate must be greater than 0")
        if info.field_name == "source_amount" and checked is not None and checked < 0:
            raise ValueError("source_amount must be non-negative")
        return checked

    @field_validator("source_currency", mode="before")
    @classmethod
    def _validate_source_currency(cls, value: Any) -> Any:
        return _validate_currency_code(value, allow_none=True)

    @model_validator(mode="after")
    def _validate_transaction_invariants(self) -> "TransactionCreate":
        if self.price_at_transaction is not None and self.price_at_transaction < 0:
            raise ValueError("price_at_transaction must be non-negative")
        if self.source_amount is not None and self.source_amount < 0:
            raise ValueError("source_amount must be non-negative")
        if self.transaction_type == models.TransactionType.BUY:
            if self.quantity_change <= 0:
                raise ValueError("BUY requires quantity_change > 0")
            if self.amount > 0:
                raise ValueError("BUY requires amount <= 0")
        elif self.transaction_type == models.TransactionType.SELL:
            if self.quantity_change >= 0:
                raise ValueError("SELL requires quantity_change < 0")
            if self.amount < 0:
                raise ValueError("SELL requires amount >= 0")
        return self


class TransactionResponse(BaseModel):
    """Serialized transaction record returned to API clients."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    asset_id: int
    transaction_type: models.TransactionType
    amount: float
    quantity_change: float
    balance_after: float
    realized_pnl: float | None = None
    exchange_rate: float
    source_amount: float | None = None
    source_currency: str | None = None
    note: str | None = None
    transaction_date: datetime
    related_transaction_id: int | None = None


class AssetCreate(BaseModel):
    """Request payload for creating an asset and optional genesis transaction."""

    name: str
    asset_type: models.AssetType
    currency: str = "TWD"
    symbol: str | None = None
    initial_total_cost: float = Field(
        0.0, description="Initial total cost or initial balance"
    )
    initial_quantity: float = Field(0.0, description="Initial quantity")
    source_asset_id: int | None = Field(
        None, description="ID of the asset used to pay for this new asset"
    )
    source_amount: float | None = Field(
        None, description="Actual initial deducted amount"
    )
    source_currency: str | None = Field(
        None, description="Initial source currency code"
    )
    exchange_rate: float | None = Field(
        default=None, description="Exchange rate at the time of creation"
    )
    transaction_time: datetime | None = Field(
        default=None,
        description="Optional override timestamp for the initial transaction.",
    )
    include_in_net_worth: bool = True
    meta_data: dict[str, Any] = Field(default_factory=dict)

    @field_validator("name", mode="before")
    @classmethod
    def _validate_asset_name(cls, value: Any) -> Any:
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                raise ValueError("Asset name must not be blank")
            return stripped
        return value

    @field_validator("currency", mode="before")
    @classmethod
    def _validate_currency(cls, value: Any) -> Any:
        return _validate_currency_code(value, allow_none=False)

    @field_validator("source_currency", mode="before")
    @classmethod
    def _validate_source_currency(cls, value: Any) -> Any:
        return _validate_currency_code(value, allow_none=True)

    @field_validator(
        "initial_total_cost",
        "initial_quantity",
        "source_amount",
        "exchange_rate",
    )
    @classmethod
    def _validate_finite_numbers(
        cls, value: float | None, info: ValidationInfo
    ) -> float | None:
        checked = _require_finite_float(value, info.field_name or "value")
        if info.field_name == "exchange_rate" and checked is not None and checked <= 0:
            raise ValueError("exchange_rate must be greater than 0")
        if info.field_name == "source_amount" and checked is not None and checked < 0:
            raise ValueError("source_amount must be non-negative")
        return checked

    @field_validator("meta_data", mode="before")
    @classmethod
    def _coerce_null_meta_data(cls, value: Any) -> Any:
        if value is None:
            return {}
        return value

    @field_validator("transaction_time")
    @classmethod
    def _normalize_transaction_time(cls, value: datetime | None) -> datetime | None:
        return _normalize_optional_datetime(value)


class AssetUpdate(BaseModel):
    """Request payload for partial asset updates."""

    name: str | None = None
    symbol: str | None = None
    include_in_net_worth: bool | None = None
    meta_data: dict[str, Any] | None = None

    @field_validator("name", mode="before")
    @classmethod
    def _validate_optional_name(cls, value: Any) -> Any:
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                raise ValueError("Asset name must not be blank")
            return stripped
        return value

    @model_validator(mode="after")
    def _reject_explicit_null_required_fields(self) -> "AssetUpdate":
        if "name" in self.model_fields_set and self.name is None:
            raise ValueError("name must not be null")
        if (
            "include_in_net_worth" in self.model_fields_set
            and self.include_in_net_worth is None
        ):
            raise ValueError("include_in_net_worth must not be null")
        return self


class AssetSnapshotResponse(BaseModel):
    """Serialized daily asset snapshot for trend charting."""

    model_config = ConfigDict(from_attributes=True)

    snapshot_date: date
    total_net_worth: float
    breakdown: dict[str, Any]


class AssetResponse(BaseModel):
    """Serialized asset summary returned to API clients."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    asset_type: models.AssetType
    status: models.AssetStatus
    currency: str
    symbol: str | None = None
    quantity: float
    average_cost: float
    book_value: float
    include_in_net_worth: bool
    meta_data: dict[str, Any] | None = None


class StockPriceResponse(BaseModel):
    """Serialized stock quote payload."""

    ticker: str
    price: float
    currency: str


class ExchangeRateResponse(BaseModel):
    """Serialized foreign exchange rate payload."""

    model_config = ConfigDict(populate_by_name=True)

    from_currency: str = Field(..., alias="from")
    to_currency: str = Field(..., alias="to")
    rate: float
    updated_at: datetime


class UserRead(BaseModel):
    """Serialized user profile returned to API clients."""

    model_config = ConfigDict(from_attributes=True)

    uid: str
    email: str | None = None
    role: models.UserRole
    is_active: bool = True
    created_at: datetime
    last_login_at: datetime | None = None
    has_seen_friend_code_prompt: bool


class UserRoleUpdate(BaseModel):
    """Admin payload for updating a user's RBAC role."""

    role: models.UserRole


class UserStatusUpdate(BaseModel):
    """Admin payload for activating or deactivating a user account."""

    is_active: bool


class FriendCodeRedeem(BaseModel):
    """Payload for redeeming a friend invite code."""

    code: str = Field(..., description="The friend code to redeem")


class FriendCodeRead(BaseModel):
    """Serialized friend code record with optional redeemer details."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    is_used: bool
    used_at: datetime | None = None
    created_at: datetime
    used_by_user: UserRead | None = None


class FriendCodeCreate(BaseModel):
    """Admin payload for generating a batch of friend invite codes."""

    count: int = Field(1, gt=0, le=20, description="Number of codes to generate")


class ApiTokenCreate(BaseModel):
    """Request payload for minting a Personal API Token."""

    name: str = Field(..., min_length=1, max_length=100)
    scopes: list[str] = Field(default_factory=lambda: list(ALL_SCOPES))
    expires_at: datetime | None = None

    @field_validator("name", mode="before")
    @classmethod
    def _strip_and_validate_name(cls, value: Any) -> Any:
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                raise ValueError("Token name must not be blank")
            return stripped
        return value

    @field_validator("scopes")
    @classmethod
    def _validate_scopes(cls, scopes: list[str]) -> list[str]:
        invalid = [scope for scope in scopes if scope not in ALL_SCOPES]
        if invalid:
            raise ValueError(f"Unsupported scopes: {', '.join(invalid)}")
        if not scopes:
            raise ValueError("At least one scope must be selected")
        return list(dict.fromkeys(scopes))

    @field_validator("expires_at")
    @classmethod
    def _normalize_and_validate_expires_at(
        cls, value: datetime | None
    ) -> datetime | None:
        if value is None:
            return None
        normalized = ensure_utc(value)
        if normalized <= utcnow():
            raise ValueError("expires_at must be in the future")
        return normalized


class ApiTokenResponse(BaseModel):
    """Serialized Personal API Token metadata (never exposes token_hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    token_prefix: str
    scopes: list[str]
    last_used_at: datetime | None = None
    expires_at: datetime | None = None
    revoked_at: datetime | None = None
    created_at: datetime


class ApiTokenCreatedResponse(ApiTokenResponse):
    """Returned once on token creation; plaintext_token cannot be retrieved again."""

    plaintext_token: str
