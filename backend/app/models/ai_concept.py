from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class AiConceptSet(Base):
    """One «3 variantli dizayn»: three concepts (safe, bold, unexpected), each with the inspiration
    picture the AI drew and the plan made from it (spec 2026-12-18 «AI o'zi chizgan ilhom»).

    ``variants`` is a list of dicts, one per kind, written as each one is ready so the studio can fill
    its cards one by one: kind, status (pending|drawing|planning|ready|failed), name, idea, palette,
    image_key, image_url, plan, price_uzs, error, and ``concept`` (the server-only part: the image
    prompt and what the concept wanted of the walls and floor, never sent to the client).
    ``fallback_plan`` is the plain single design given when no picture could be drawn. Pictures live
    under ``ai-inspiration/<room_id>/<set_id>/`` and are deleted with the row (30 days, the room or
    the account going).
    """

    __tablename__ = "ai_concept_sets"
    __table_args__ = (Index("ix_ai_concept_sets_room_created", "room_id", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    room_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("rooms.id", ondelete="CASCADE"), nullable=False,
    )
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    room_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # running | done | fallback | failed
    status: Mapped[str] = mapped_column(String(12), nullable=False, default="running", server_default="running")
    variants: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, default=list, server_default="[]")
    fallback_plan: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    # What the previous set («Boshqa variant») had: its concepts' names and palettes.
    avoid: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, default=list, server_default="[]")
    # The ready-made style the set was asked from ({"id": preset id, "note": its description}), or None.
    style: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    # {kind: retries used}: a failed card may be retried twice, free.
    retries: Mapped[dict[str, int]] = mapped_column(JSONB, nullable=False, default=dict, server_default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False,
    )

    def __init__(self, **kwargs: Any) -> None:
        kwargs.setdefault("status", "running")
        kwargs.setdefault("variants", [])
        kwargs.setdefault("avoid", [])
        kwargs.setdefault("retries", {})
        super().__init__(**kwargs)
