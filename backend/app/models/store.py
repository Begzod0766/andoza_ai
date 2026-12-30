from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Numeric, String, func, select
from sqlalchemy.sql.elements import ColumnElement
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

# The partner tiers the app knows how to render. `lib/providers/
# shop_provider.dart` in the mobile app treats anything outside gold /
# platinum as a plain, non-official dealer, so an unrecognised tier does not
# error anywhere — it just silently downgrades the store's badge. Kept
# enforceable rather than documented: the CHECK below covers every writer
# (seeders, one-off scripts, psql) and app.schemas.admin_catalog re-exports
# this tuple so the admin API validates against the same list.
PARTNER_TIERS = ("standard", "gold", "platinum")

# Where a seller's shop (or a model a seller uploads) stands with the admins.
# A pending or rejected one is also is_active=False, so every existing public
# query — which already filters on is_active — hides it without knowing about
# moderation. Rows that predate sellers are 'approved'.
MODERATION_STATUSES = ("pending", "approved", "rejected")


class Store(Base):
    __tablename__ = "stores"
    __table_args__ = (
        CheckConstraint(
            "partner_tier IN (%s)" % ", ".join(f"'{t}'" for t in PARTNER_TIERS),
            name="ck_stores_partner_tier",
        ),
        CheckConstraint(
            "status IN (%s)" % ", ".join(f"'{t}'" for t in MODERATION_STATUSES),
            name="ck_stores_status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    district: Mapped[str | None] = mapped_column(String(100), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(20), nullable=True)
    telegram: Mapped[str | None] = mapped_column(String(100), nullable=True)
    # Where the shop is: a street address and a map point, shown on the estimate's shop
    # cards and map. Empty for a shop until its owner or an admin enters them.
    address: Mapped[str | None] = mapped_column(String(300), nullable=True)
    # A short hint next to the address ("metro yonida"), what people in Tashkent give
    # instead of a house number. Empty for a shop until its owner enters one.
    landmark: Mapped[str | None] = mapped_column(String(120), nullable=True)
    lat: Mapped[float | None] = mapped_column(Numeric(9, 6), nullable=True)
    lng: Mapped[float | None] = mapped_column(Numeric(9, 6), nullable=True)
    logo_color: Mapped[str | None] = mapped_column(
        String(7), nullable=True, comment="Hex colour code, e.g. #FF5733"
    )
    partner_tier: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="standard",
        comment="standard | gold | platinum",  # see PARTNER_TIERS / ck_stores_partner_tier
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        unique=True,
        comment="The seller who runs this shop; null for shops the admins manage. "
                "A user owns at most one shop. Owning one is what makes someone a seller.",
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="approved",
        server_default="approved",
        comment="pending | approved | rejected — see MODERATION_STATUSES",
    )
    moderation_note: Mapped[str | None] = mapped_column(
        String(300), nullable=True, comment="Why an admin rejected it, shown to the seller"
    )
    is_demo: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
        comment="A presentation store seeded from public data without a contract "
                "(app/seed_demo_stores.py); `--remove` deletes exactly these",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    # Relationships
    materials: Mapped[list["Material"]] = relationship(  # noqa: F821
        "Material",
        back_populates="store",
        cascade="all, delete-orphan",
        lazy="select",
    )
    furniture_items: Mapped[list["Furniture"]] = relationship(  # noqa: F821
        "Furniture",
        back_populates="store",
        cascade="all, delete-orphan",
        lazy="select",
    )
    wallpapers: Mapped[list["Wallpaper"]] = relationship(  # noqa: F821
        "Wallpaper",
        back_populates="store",
        cascade="all, delete-orphan",
        lazy="select",
    )

    def __repr__(self) -> str:
        return f"<Store id={self.id} name={self.name!r} tier={self.partner_tier!r}>"


def in_open_shop(item) -> ColumnElement[bool]:
    """WHERE clause for a catalog item (Furniture, Material) whose shop is
    open: no shop at all (admin-owned), or a shop that is is_active. A
    pending, rejected or switched-off shop takes its items with it, so they
    can be neither listed nor ordered."""
    open_shops = select(Store.id).where(Store.is_active.is_(True))
    return item.store_id.is_(None) | item.store_id.in_(open_shops)


# These fixtures are attached to otherwise live stores. Exclude only the
# known SKUs, never a merchant or a name fragment.
QA_SOCKET_ID = uuid.UUID("fff16953-170e-420a-8888-ee57ada28ce5")
QA_MOBILE_MODEL_ID = uuid.UUID("bf344492-abf8-444c-9a14-fb7cd727e1f5")
MISFILED_FLOOR_ID = uuid.UUID("731bafb6-4ba8-4e08-a4b7-51f00b869214")


def material_approved() -> ColumnElement[bool]:
    """WHERE clause: a material an admin has approved (every admin and seed row is). Used
    where a material is looked up by id (a room's picked floor): a shop's tile whose price
    edit sent it back to review must not price anyone's room meanwhile."""
    from app.models.material import Material

    # The linoleum SKU was filed as tile. Once the seller corrects this
    # particular listing, it is eligible again without a catalogue migration.
    misfiled = (
        (Material.id == MISFILED_FLOOR_ID)
        & (Material.category == "plitka")
        & (Material.name_uz == "parket obichniy (linoleum)")
    )
    return (Material.status == "approved") & (Material.id != QA_SOCKET_ID) & ~misfiled


def material_live() -> ColumnElement[bool]:
    """WHERE clause for a material buyers may see: active, approved, in an open shop."""
    from app.models.material import Material

    return (
        Material.is_active.is_(True) & material_approved() & in_open_shop(Material)
        & (Material.store_id.is_(None) | Material.store_id.not_in(QA_STORES))
    )


# Legacy QA stores predate the demo marker. Use immutable ids, never a
# substring of a real merchant's name. New fixtures should set is_demo.
QA_STORES = (
    uuid.UUID("5b39f95f-7c5e-48e6-82fa-2fab5ab5a8fd"),
    uuid.UUID("e759fe61-0ffd-46e0-a7ee-2318e6b1c71b"),
)


def retail_store() -> ColumnElement[bool]:
    return (
        Store.is_active.is_(True)
        & (Store.status == "approved")
        & Store.is_demo.is_(False)
        & Store.id.not_in(QA_STORES)
    )


def retail_item(item) -> ColumnElement[bool]:
    # Admin-owned rows are not attached to any shop.
    return item.store_id.is_(None) | item.store_id.in_(select(Store.id).where(retail_store()))


def retail_furniture() -> ColumnElement[bool]:
    from app.models.furniture import Furniture

    return (
        Furniture.is_active.is_(True)
        & (Furniture.status == "approved")
        & Furniture.price_estimated.is_(False)
        & (Furniture.id != QA_MOBILE_MODEL_ID)
        & retail_item(Furniture)
    )


def retail_material() -> ColumnElement[bool]:
    from app.models.material import Material

    return Material.is_active.is_(True) & material_approved() & retail_item(Material)
