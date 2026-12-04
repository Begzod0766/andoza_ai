"""«Korobka smetasi» waitlist (spec 2026-12-04-smeta-navbat-design).

Visits are anonymous: a random id the browser made, the A/B variant and the
link's source tag. A signup keeps only the contact and two optional answers —
no name, IP or device (personal data stays minimal: prod is not in Uzbekistan).
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, Integer, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class WaitlistVisit(Base):
    __tablename__ = "waitlist_visits"
    __table_args__ = (CheckConstraint("variant IN ('a', 'b')", name="ck_waitlist_visits_variant"),)

    visitor_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    variant: Mapped[str] = mapped_column(String(1), nullable=False)
    utm_source: Mapped[str | None] = mapped_column(String(40), nullable=True)
    language: Mapped[str] = mapped_column(String(2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class WaitlistSignup(Base):
    __tablename__ = "waitlist_signups"
    __table_args__ = (
        CheckConstraint("variant IN ('a', 'b')", name="ck_waitlist_signups_variant"),
        CheckConstraint("contact_kind IN ('phone', 'telegram')", name="ck_waitlist_signups_kind"),
        CheckConstraint(
            "apartment_state IS NULL OR apartment_state IN ('korobka', 'secondary')",
            name="ck_waitlist_signups_apartment",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    contact: Mapped[str] = mapped_column(String(40), nullable=False, unique=True)
    contact_kind: Mapped[str] = mapped_column(String(10), nullable=False)
    variant: Mapped[str] = mapped_column(String(1), nullable=False)
    price_uzs: Mapped[int] = mapped_column(Integer, nullable=False)
    language: Mapped[str] = mapped_column(String(2), nullable=False)
    utm_source: Mapped[str | None] = mapped_column(String(40), nullable=True)
    apartment_state: Mapped[str | None] = mapped_column(String(10), nullable=True)
    from_abroad: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    visitor_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
