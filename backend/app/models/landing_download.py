"""Daily App Store and Google Play reports for the andoza_landing campaign."""
from __future__ import annotations

from datetime import date as CalendarDate

from sqlalchemy import CheckConstraint, Date, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class LandingDownload(Base):
    __tablename__ = "landing_downloads"
    __table_args__ = (
        CheckConstraint("platform IN ('ios', 'android')", name="ck_landing_downloads_platform"),
        CheckConstraint("downloads BETWEEN 0 AND 10000000", name="ck_landing_downloads_count"),
    )

    date: Mapped[CalendarDate] = mapped_column(Date, primary_key=True)
    platform: Mapped[str] = mapped_column(String(7), primary_key=True)
    downloads: Mapped[int] = mapped_column(Integer, nullable=False)
