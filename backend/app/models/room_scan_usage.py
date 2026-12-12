"""One row per LiDAR room-scan upload, with the scan's mode (2026-12-12).

«Oddiy» (``simple``) scans keep only the geometry; «Real» (``real``) scans also send
wall/floor/ceiling frames for the AI finish analysis, which costs tokens. Real scans
will later be free once and then need a subscription, so the count must survive the
room: the phone makes a new room for every scan and the re-scan dedupe
(room_scan_dedupe) deletes the earlier one. Hence a ledger keyed by user, with the
room id kept as a plain column (no foreign key). Nothing reads it yet.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

SCAN_MODES = ("simple", "real")


class RoomScanUsage(Base):
    __tablename__ = "room_scan_usage"
    __table_args__ = (
        Index("ix_room_scan_usage_user_mode", "user_id", "mode"),
        CheckConstraint("mode IN ('simple', 'real')", name="ck_room_scan_usage_mode"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    room_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    mode: Mapped[str] = mapped_column(String(10), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now())
