"""One row per Studio user event (spec 2026-12-09-studio-user-events-design).

``name`` is on a whitelist, ``props`` keeps only whitelisted keys with slug or
number values (app.core.user_events) — never free text, phone, email or URLs.
``session_id`` is a random per-tab id, not tied to the device. Rows older than
USER_EVENTS_RETENTION_DAYS are deleted by cleanup_user_events.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Identity, Index, String, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class UserEvent(Base):
    __tablename__ = "user_events"
    __table_args__ = (
        Index("ix_user_events_created_at", "created_at"),
        Index("ix_user_events_name_created", "name", "created_at"),
        Index(
            "ix_user_events_user_created", "user_id", "created_at",
            postgresql_where=text("user_id IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    session_id: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(40), nullable=False)
    platform: Mapped[str] = mapped_column(String(10), nullable=False)
    props: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
