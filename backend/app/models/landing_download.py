"""Store-wide totals, andoza_landing campaign totals and per-store sync state."""
from __future__ import annotations

from datetime import date as CalendarDate
from datetime import datetime
from typing import Literal

from sqlalchemy import Boolean, CheckConstraint, Date, DateTime, Integer, String, false
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

PLATFORMS = ("ios", "android")
SyncStatus = Literal["unconfigured", "pending", "ok", "error", "partial"]
SyncReason = Literal["access", "pending", "missing_credentials", "unavailable", "invalid_report"]


class LandingDownload(Base):
    __tablename__ = "landing_downloads"
    __table_args__ = (
        CheckConstraint("platform IN ('ios', 'android')", name="ck_landing_downloads_platform"),
        CheckConstraint("downloads BETWEEN 0 AND 10000000", name="ck_landing_downloads_count"),
    )

    date: Mapped[CalendarDate] = mapped_column(Date, primary_key=True)
    platform: Mapped[str] = mapped_column(String(7), primary_key=True)
    downloads: Mapped[int] = mapped_column(Integer, nullable=False)
    imported: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())


class StoreDownload(Base):
    __tablename__ = "store_downloads"
    __table_args__ = (
        CheckConstraint("platform IN ('ios', 'android')", name="ck_store_downloads_platform"),
        CheckConstraint("downloads BETWEEN 0 AND 10000000", name="ck_store_downloads_count"),
    )

    date: Mapped[CalendarDate] = mapped_column(Date, primary_key=True)
    platform: Mapped[str] = mapped_column(String(7), primary_key=True)
    downloads: Mapped[int] = mapped_column(Integer, nullable=False)
    # A verified Play Console daily snapshot can predate bucket access.
    from_console: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())


class StoreSync(Base):
    __tablename__ = "store_sync"
    __table_args__ = (
        CheckConstraint("platform IN ('ios', 'android')", name="ck_store_sync_platform"),
        CheckConstraint("status IN ('unconfigured', 'pending', 'ok', 'error', 'partial')", name="ck_store_sync_status"),
        CheckConstraint(
            "reason IN ('access', 'pending', 'missing_credentials', 'unavailable', 'invalid_report')",
            name="ck_store_sync_reason",
        ),
    )

    platform: Mapped[str] = mapped_column(String(7), primary_key=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    reason: Mapped[str | None] = mapped_column(String(24))
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
