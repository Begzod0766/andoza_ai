from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Numeric, SmallInteger, String, func
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.store import MODERATION_STATUSES


class Furniture(Base):
    __tablename__ = "furniture"
    __table_args__ = (
        CheckConstraint(
            "status IN (%s)" % ", ".join(f"'{t}'" for t in MODERATION_STATUSES),
            name="ck_furniture_status",
        ),
        CheckConstraint("model_yaw IN (0, 90, 180, 270)", name="ck_furniture_model_yaw"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        index=True,
    )
    store_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("stores.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
        comment="Nullable — built-in/generic items have no associated store",
    )
    category: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    name_uz: Mapped[str] = mapped_column(String(200), nullable=False)
    price_estimated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    price_uzs: Mapped[int | None] = mapped_column(
        BigInteger,
        nullable=True,
        comment="Retail price in UZS; null for generic catalogue items",
    )
    glb_key: Mapped[str | None] = mapped_column(
        String(200),
        nullable=True,
        comment="S3 key for the .glb 3-D model file",
    )
    glb_opt_key: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
        comment="Compressed copy of the .glb (meshopt + WebP); served instead of glb_key when set",
    )
    thumbnail_key: Mapped[str | None] = mapped_column(
        String(200),
        nullable=True,
        comment="S3 key for the model's preview image",
    )
    room_type: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
        index=True,
        comment="Room this model is meant for (mehmonxona/oshxona/yotoqxona/"
                "hammom/balkon); null means usable in every room",
    )
    styles: Mapped[list[str]] = mapped_column(
        ARRAY(String(20)),
        nullable=False,
        default=list,
        server_default="{}",
        comment="Design styles this model suits (neoklassika/klassik/zamonaviy/...); "
                "empty means it suits every style",
    )
    styles_source: Mapped[str | None] = mapped_column(
        String(10),
        nullable=True,
        comment="Who set styles: manual (seller/admin), ai, or null (never set)",
    )
    placement: Mapped[str] = mapped_column(
        String(10),
        nullable=False,
        default="pol",
        server_default="pol",
        comment="Where this model is meant to sit inside a room: "
                "pol (floor-standing) / devor (wall-mounted) / shift (ceiling-hung)",
    )
    model_yaw: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=0,
        server_default="0",
        comment="Degrees (0/90/180/270) the studio turns the GLB so its front faces the "
                "room; footprint_w/d are stored after this turn",
    )
    footprint_w: Mapped[float | None] = mapped_column(
        Numeric(6, 2),
        nullable=True,
        comment="Footprint width in centimetres",
    )
    footprint_d: Mapped[float | None] = mapped_column(
        Numeric(6, 2),
        nullable=True,
        comment="Footprint depth in centimetres",
    )
    exact_size: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false", default=False)
    height_cm: Mapped[float | None] = mapped_column(
        Numeric(6, 2),
        nullable=True,
        comment="Height in centimetres; lets the AI layout keep tall pieces away from windows",
    )
    attribution: Mapped[dict | None] = mapped_column(
        JSONB,
        nullable=True,
        comment="Credit the model's licence requires (CC BY): title, author, source_url, "
                "license, license_url; null when none is needed",
    )
    # 1-3 colours of the thumbnail's piece, dominant first (product_description.object_colors): the AI
    # designer picks a sofa of the picture's colour by them. None: not read yet; []: nothing to read.
    ai_colors: Mapped[list[str] | None] = mapped_column(ARRAY(String(7)), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        index=True,
        default="approved",
        server_default="approved",
        comment="pending | approved | rejected. A seller's upload starts pending (and "
                "inactive) until an admin approves it; see MODERATION_STATUSES.",
    )
    moderation_note: Mapped[str | None] = mapped_column(
        String(300), nullable=True, comment="Why an admin rejected it, shown to the seller"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    # Relationships
    store: Mapped["Store | None"] = relationship(  # noqa: F821
        "Store",
        back_populates="furniture_items",
        lazy="select",
    )

    def apply_seller_edits(self, changes: dict[str, object]) -> None:
        """Apply validated seller fields. Only complete measurements override legacy scaling."""
        for field, value in changes.items():
            if field == "name_uz" and isinstance(value, str):
                value = value.strip()
            if field == "price_uzs" and value != self.price_uzs:
                self.price_estimated = False
            setattr(self, field, value)
        axes = {"footprint_w", "footprint_d", "height_cm"}
        if axes.intersection(changes):
            self.exact_size = (bool(self.exact_size) or axes.issubset(changes)) and all(
                getattr(self, axis) is not None for axis in axes
            )

    def __repr__(self) -> str:
        return f"<Furniture id={self.id} name={self.name_uz!r} category={self.category!r}>"
