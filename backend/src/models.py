"""SQLAlchemy 2.0 ORM models and domain enums."""

import enum
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from fastapi_core.oauth import OAuthModels, create_oauth_models
from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    true,
)
from sqlalchemy.ext.mutable import MutableDict
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.core.time import utcnow
from src.database import Base, UTCDateTime


class AssetType(enum.StrEnum):
    """Supported asset and liability classifications."""

    CASH = "CASH"
    STOCK = "STOCK"
    CRYPTO = "CRYPTO"
    GOLD = "GOLD"
    LIABILITY = "LIABILITY"
    CREDIT_CARD = "CREDIT_CARD"
    PENDING = "PENDING"


class AssetStatus(enum.StrEnum):
    """Lifecycle status of an asset."""

    ACTIVE = "ACTIVE"
    ARCHIVED = "ARCHIVED"


class TransactionType(enum.StrEnum):
    """Supported ledger transaction types."""

    INITIAL = "INITIAL"
    DEPOSIT = "DEPOSIT"
    WITHDRAW = "WITHDRAW"
    BUY = "BUY"
    SELL = "SELL"
    DIVIDEND = "DIVIDEND"
    TRANSFER_OUT = "TRANSFER_OUT"
    TRANSFER_IN = "TRANSFER_IN"
    ADJUSTMENT = "ADJUSTMENT"
    INTEREST = "INTEREST"


class UserRole(enum.StrEnum):
    """RBAC roles ordered by decreasing privilege."""

    OWNER = "OWNER"
    ADMIN = "ADMIN"
    FRIEND = "FRIEND"
    PAID = "PAID"
    USER = "USER"


class Asset(Base):
    """Tracked financial holding, cash account, or liability."""

    __tablename__ = "assets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    user_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    asset_type: Mapped[AssetType] = mapped_column(Enum(AssetType), nullable=False)
    status: Mapped[AssetStatus] = mapped_column(
        Enum(AssetStatus), default=AssetStatus.ACTIVE, nullable=True
    )
    include_in_net_worth: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=True
    )
    quantity: Mapped[Decimal] = mapped_column(
        Numeric(20, 8), default=Decimal("0"), nullable=True
    )
    average_cost: Mapped[Decimal] = mapped_column(
        Numeric(20, 8), default=Decimal("0"), nullable=True
    )
    book_value: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), default=Decimal("0"), nullable=True
    )
    currency: Mapped[str] = mapped_column(String(3), default="TWD", nullable=False)
    symbol: Mapped[str | None] = mapped_column(String, nullable=True)
    meta_data: Mapped[dict[str, Any] | None] = mapped_column(
        MutableDict.as_mutable(JSON), default=dict, nullable=True
    )

    transactions: Mapped[list["Transaction"]] = relationship(
        "Transaction", back_populates="asset", cascade="all, delete-orphan"
    )


class Transaction(Base):
    """Immutable ledger entry mutating an asset's cost basis or balance."""

    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    asset_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("assets.id"), nullable=True, index=True
    )
    user_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    transaction_type: Mapped[TransactionType] = mapped_column(
        Enum(TransactionType), nullable=False
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    quantity_change: Mapped[Decimal] = mapped_column(
        Numeric(20, 8), default=Decimal("0"), nullable=True
    )
    price_at_transaction: Mapped[Decimal | None] = mapped_column(
        Numeric(20, 8), nullable=True
    )
    exchange_rate: Mapped[Decimal] = mapped_column(
        Numeric(20, 8), default=Decimal("1"), nullable=False
    )
    source_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    source_currency: Mapped[str | None] = mapped_column(String(3), nullable=True)
    balance_after: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=True)
    realized_pnl: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    note: Mapped[str | None] = mapped_column(String, nullable=True)
    related_transaction_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    transaction_date: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, nullable=True
    )

    asset: Mapped["Asset | None"] = relationship("Asset", back_populates="transactions")


class User(Base):
    """Authenticated user account keyed by Firebase UID."""

    __tablename__ = "users"

    uid: Mapped[str] = mapped_column(String, primary_key=True, index=True)
    email: Mapped[str | None] = mapped_column(
        String, unique=True, index=True, nullable=True
    )
    role: Mapped[UserRole] = mapped_column(
        Enum(UserRole), nullable=False, default=UserRole.USER
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=true()
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, onupdate=utcnow, nullable=True
    )
    last_login_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime(), nullable=True
    )
    has_seen_friend_code_prompt: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="0"
    )

    friend_code: Mapped["FriendCode | None"] = relationship(
        "FriendCode", back_populates="used_by_user", uselist=False
    )


class FriendCode(Base):
    """Single-use invite code granting FRIEND role access."""

    __tablename__ = "friend_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String, unique=True, index=True, nullable=False)
    is_used: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    used_by_uid: Mapped[str | None] = mapped_column(
        String, ForeignKey("users.uid"), nullable=True, index=True
    )
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, nullable=True
    )

    used_by_user: Mapped["User | None"] = relationship(
        "User", back_populates="friend_code"
    )


class AssetSnapshot(Base):
    """Daily net-worth rollup persisted per user and date."""

    __tablename__ = "asset_snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[str] = mapped_column(
        String, ForeignKey("users.uid"), nullable=False, index=True
    )
    snapshot_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    total_net_worth: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    breakdown: Mapped[dict[str, float]] = mapped_column(
        MutableDict.as_mutable(JSON), default=dict, nullable=True
    )

    __table_args__ = (
        UniqueConstraint("user_id", "snapshot_date", name="_user_date_uc"),
    )


class ApiToken(Base):
    """Scoped Personal API Token for Remote MCP and external REST clients."""

    __tablename__ = "api_tokens"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        String,
        ForeignKey("users.uid", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    token_prefix: Mapped[str] = mapped_column(String(16), nullable=False)
    token_hash: Mapped[str] = mapped_column(
        String(64), unique=True, index=True, nullable=False
    )
    scopes: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    last_used_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(),
        nullable=False,
        default=utcnow,
    )


OAUTH_MODELS: OAuthModels = create_oauth_models(
    Base,
    user_fk="users.uid",
    user_id_length=128,
)
OAuthClient = OAUTH_MODELS.client
OAuthAuthRequest = OAUTH_MODELS.auth_request
OAuthGrant = OAUTH_MODELS.grant
OAuthAuthorizationCode = OAUTH_MODELS.authorization_code
OAuthToken = OAUTH_MODELS.token
