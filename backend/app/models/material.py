from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.storage import public_url
from app.database import Base

# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------

MaterialCategory = Enum(
    "boyoq",
    "oboy",
    "dekorativ",
    "laminat",
    "parket",
    "plitka",
    "eshik",
    "deraza",
    "gips",
    "sement",
    "santexnika",
    "elektr_mat",
    # Sheet goods and fittings a cabinet is made of (the /mebel mini-app).
    "ldsp",
    "mdf",
    "hdf",
    "kromka",
    "furnitura",
    # A shop's own ceiling materials (2026-12-14, seller catalogue step 3): each its own kind,
    # named as the estimate line it prices (app.services.seller_kinds).
    "natyajnoy",
    "gipsokarton",
    "profil",
    "led_lenta",
    "galtel",
    # A shop's own electrical products (2026-12-14, step 4): each kind priced by the variant the
    # seller picks (its smeta_key).
    "rozetka",
    "vyklyuchatel",
    "kabel",
    "shchit",
    "chiroq",
    # A shop's own plumbing parts (2026-12-14, step 5): mixers, traps, towel rails, water heaters,
    # WC frames, taps and the other parts, each priced by the variant the seller picks.
    "smesitel",
    "sifon",
    "sochiq_quritgich",
    "boyler",
    "installyatsiya",
    "santex_qism",
    # A shop's own skirting boards and radiators (2026-12-14, step 6), priced on the estimate's
    # skirting line and (when picked) its radiators.
    "plintus",
    "radiator",
    # A shop's own building materials (2026-12-14, step 7): each named as the estimate key it prices.
    "suvoq",
    "shpatlyovka",
    "grunt",
    "plitka_yelimi",
    "zatirka",
    "gidro_mastika",
    "gidro_lenta",
    "skinali",
    "styajka",
    "silikon",
    name="material_category",
)

MaterialUnit = Enum(
    "litr",
    "rulon",
    "m2",
    "qop",
    "dona",
    "m",
    "komplekt",
    name="material_unit",
)


# The categories a shop adds itself from the app: tile and floor boards (2026-12-12), wall paint
# (2026-12-14). What each one takes and how the estimate prices it: app.services.seller_kinds.
# Doors and windows (2026-12-14, step 2). Ceiling materials (step 3): stretch film, gypsum board,
# frame profile, LED strip, cornice.
CEILING_MATERIAL_CATEGORIES = ("natyajnoy", "gipsokarton", "profil", "led_lenta", "galtel")
# Electrical products (step 4): socket, switch, cable, distribution panel, light fixture.
ELECTRICAL_MATERIAL_CATEGORIES = ("rozetka", "vyklyuchatel", "kabel", "shchit", "chiroq")
# Plumbing parts (step 5): mixer, trap/drain, towel rail, water heater, WC frame, taps and other parts.
PLUMBING_MATERIAL_CATEGORIES = ("smesitel", "sifon", "sochiq_quritgich", "boyler", "installyatsiya", "santex_qism")
# Skirting boards and radiators (step 6).
PLINTH_RADIATOR_CATEGORIES = ("plintus", "radiator")
# Building materials (step 7): the mixes bought by the pack, waterproofing, glass backsplash, silicone.
BUILDING_MATERIAL_CATEGORIES = ("suvoq", "shpatlyovka", "grunt", "plitka_yelimi", "zatirka", "gidro_mastika",
                                "gidro_lenta", "skinali", "styajka", "silikon")
SELLER_MATERIAL_CATEGORIES = ("plitka", "parket", "laminat", "boyoq", "eshik", "deraza", *CEILING_MATERIAL_CATEGORIES,
                              *ELECTRICAL_MATERIAL_CATEGORIES, *PLUMBING_MATERIAL_CATEGORIES,
                              *PLINTH_RADIATOR_CATEGORIES, *BUILDING_MATERIAL_CATEGORIES)
# What a skirting board is made of, and a radiator (aluminium and bimetal are sectional, steel a panel).
PLINTH_MATERIALS = ("mdf", "pvc", "wood", "aluminum", "polyurethane")
RADIATOR_MATERIALS = ("aluminum", "bimetal", "steel")
# A stretch film's sheen.
FILM_FINISHES = ("matte", "glossy")
MATERIAL_STATUSES = ("pending", "approved", "rejected")
TILE_FINISHES = ("glossy", "matte")
# A paint's sheen: mat, yarim-mat, glyanets.
PAINT_FINISHES = ("matte", "satin", "glossy")
TILE_SURFACES = ("pol", "devor", "both")
# A shop door (2026-12-14): how it opens (the Studio's door kinds, lib/doorKinds.ts, minus the bare
# 'opening') and whether it is an interior or an entrance door.
DOOR_KINDS = ("hinged", "double_hinged", "sliding", "double_sliding")
DOOR_USES = ("ichki", "kirish")
# A shop window: its opening scheme, frame material and number of panes.
WINDOW_OPENINGS = ("fixed", "casement", "tilt_turn", "sliding")
FRAME_MATERIALS = ("pvc", "aluminum", "wood")
# Where a catalogue row's own surface photo lives (2026-12-13): a face cut from an admin or demo
# row's product picture (scripts/catalog_3d_faces.py), stored apart from that picture.
FACE_KEY_PREFIX = "materials/faces/"


class Material(Base):
    __tablename__ = "materials"
    __table_args__ = (
        CheckConstraint("status IN ('pending', 'approved', 'rejected')", name="ck_materials_status"),
        CheckConstraint("finish IS NULL OR finish IN ('glossy', 'matte', 'satin')", name="ck_materials_finish"),
        CheckConstraint("surface IS NULL OR surface IN ('pol', 'devor', 'both')", name="ck_materials_surface"),
        CheckConstraint("(tile_w_mm IS NULL) = (tile_h_mm IS NULL)", name="ck_materials_tile_size_pair"),
        CheckConstraint("(face_w_mm IS NULL) = (face_h_mm IS NULL)", name="ck_materials_face_size_pair"),
        CheckConstraint("(width_mm IS NULL) = (height_mm IS NULL)", name="ck_materials_piece_size_pair"),
        CheckConstraint("door_kind IS NULL OR door_kind IN ('hinged', 'double_hinged', 'sliding', 'double_sliding')",
                        name="ck_materials_door_kind"),
        CheckConstraint("door_use IS NULL OR door_use IN ('ichki', 'kirish')", name="ck_materials_door_use"),
        CheckConstraint("window_opening IS NULL OR window_opening IN ('fixed', 'casement', 'tilt_turn', 'sliding')",
                        name="ck_materials_window_opening"),
        CheckConstraint("frame_material IS NULL OR frame_material IN ('pvc', 'aluminum', 'wood')",
                        name="ck_materials_frame_material"),
        CheckConstraint("glazing IS NULL OR glazing BETWEEN 1 AND 3", name="ck_materials_glazing"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        index=True,
    )
    store_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("stores.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    category: Mapped[str] = mapped_column(MaterialCategory, nullable=False, index=True)
    name_uz: Mapped[str] = mapped_column(String(200), nullable=False)
    unit: Mapped[str] = mapped_column(MaterialUnit, nullable=False)
    price_uzs: Mapped[int] = mapped_column(BigInteger, nullable=False)
    color_hex: Mapped[str | None] = mapped_column(
        String(7), nullable=True, comment="7-char hex colour, e.g. #FFFFFF"
    )
    texture_key: Mapped[str | None] = mapped_column(
        String(200), nullable=True, comment="S3 object key for the texture image"
    )
    image_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    pbr_roughness: Mapped[float] = mapped_column(
        Numeric(3, 2), nullable=False, default=0.5, comment="0.0 = mirror, 1.0 = matte"
    )
    # oboy (wallpaper) only — this product's real roll size. Both stay unset
    # for every other category, and for an oboy row whose exact roll size
    # isn't known yet; the smeta engine falls back to a generic default (see
    # app.services.smeta.ROLL_WIDTH_M/ROLL_LENGTH_M) when either is None.
    roll_width_cm: Mapped[float | None] = mapped_column(
        Numeric(6, 1), nullable=True, comment="oboy only: real roll width, cm"
    )
    roll_length_m: Mapped[float | None] = mapped_column(
        Numeric(6, 2), nullable=True, comment="oboy only: real roll length, m"
    )
    # What one selling unit (`unit`) contains: 30 "kg" in a qop, 2.5 "m" in a plintus dona,
    # 3 "m2" in a gipsokarton list. Both set or both unset (CHECK in the migration). The
    # estimate needs it to turn a kg/m/m² requirement into whole packs at the shop's price.
    pack_qty: Mapped[float | None] = mapped_column(
        Numeric(10, 3), nullable=True, comment="content of one selling unit, in pack_unit"
    )
    pack_unit: Mapped[str | None] = mapped_column(
        String(10), nullable=True, comment="kg | litr | m | m2 | dona"
    )
    # Which line of the estimate this product is the shop price for ("suvoq", "grunt",
    # "shpatlyovka", "plintus", "kabel", "gipsokarton", "profil", "led_lenta", "light:<type>").
    # Unset for the products a user picks by hand (paint, wallpaper, floor).
    smeta_key: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Review state. Admin and seed rows are approved; a shop's own tile or board starts
    # pending and reaches buyers (lists, orders, estimates) only once approved, see
    # app.models.store.material_live / material_approved.
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="approved", server_default="approved", index=True
    )
    moderation_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Tile: glossy | matte, its size in mm (short side first) and where it goes
    # (pol | devor | both); a null surface means "any". Paint: matte | satin | glossy.
    finish: Mapped[str | None] = mapped_column(String(8), nullable=True)
    tile_w_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tile_h_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    surface: Mapped[str | None] = mapped_column(String(8), nullable=True)
    # Paint only, optional: the m² one litre/kg (pack_unit) covers in one coat, from the can's
    # label; the estimate uses it instead of the paint norm. A kg can always has it.
    coverage_m2: Mapped[float | None] = mapped_column(Numeric(5, 2), nullable=True)
    # A building material's consumption (2026-12-14, step 7): how much of its pack unit (kg, litre) one
    # m² takes; for plaster, a 10 mm layer. None: the estimate's norm.
    consumption_m2: Mapped[float | None] = mapped_column(Numeric(6, 3), nullable=True)
    # A shop's own paint (for now), optional: the maker's name, shown beside the product's own.
    brand: Mapped[str | None] = mapped_column(String(80), nullable=True)
    # Parquet / laminate only, optional: board thickness in mm.
    thickness_mm: Mapped[float | None] = mapped_column(Numeric(4, 1), nullable=True)
    # The real floor area, mm, that the face photo (texture_url) shows: width across the image,
    # height down it. Set for a board whose face is a patch of several planks, so the Studio lays
    # the patch at its true size; unset for a tile (its face is one tile, tile_w/h_mm).
    face_w_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    face_h_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # A shop door or window (2026-12-14): the product's own size, mm (both or neither), which the
    # Studio matches against an opening; a door's kind and use; a window's opening scheme, frame
    # material and number of panes (1–3).
    width_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height_mm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    door_kind: Mapped[str | None] = mapped_column(String(16), nullable=True)
    door_use: Mapped[str | None] = mapped_column(String(8), nullable=True)
    window_opening: Mapped[str | None] = mapped_column(String(12), nullable=True)
    frame_material: Mapped[str | None] = mapped_column(String(10), nullable=True)
    glazing: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Electrical (2026-12-14): a cable's core cross-section, mm² (3-core), and a panel's module count.
    cable_mm2: Mapped[float | None] = mapped_column(Numeric(3, 1), nullable=True)
    panel_modules: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Plumbing (2026-12-14): a water heater's tank, litres.
    volume_l: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # A skirting board's or a radiator's body (2026-12-14, step 6): PLINTH_MATERIALS / RADIATOR_MATERIALS;
    # a sectional radiator's sections (as the piece is sold; 1 = per section); its heat output, W.
    body_material: Mapped[str | None] = mapped_column(String(16), nullable=True)
    sections: Mapped[int | None] = mapped_column(Integer, nullable=True)
    heat_w: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The seller who added the row from the app; null for admin and seed rows, which the
    # seller neither sees nor edits.
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # What the AI designer knows of the picture (spec 2026-12-18, app.services.product_description):
    # its dominant colours, dominant first; a pattern kind (PATTERNS) when a vision pass ran; light/mid/dark.
    # All null until described; an undescribed product is still offered by name.
    ai_colors: Mapped[list[str] | None] = mapped_column(ARRAY(String(7)), nullable=True)
    ai_pattern: Mapped[str | None] = mapped_column(String(16), nullable=True)
    ai_tone: Mapped[str | None] = mapped_column(String(8), nullable=True)
    ai_described_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    @property
    def texture_url(self) -> str | None:
        """The photo the Studio may lay on a surface as this product's own face.

        * A face file cut for a catalogue row (``texture_key`` under ``materials/faces/``): served
          from that key, while ``image_url`` stays the product picture.
        * A shop's uploaded tile or board (``uploaded_by``, or a key under ``materials/``): its photo.

        Any other admin or seed row gives none: its image is a picture of the product (a box, a
        room, a collage), not a surface, so the 3D view never draws it."""
        key = self.texture_key or ""
        if key.startswith(FACE_KEY_PREFIX):
            return public_url(key)
        from_shop = self.uploaded_by is not None or key.startswith("materials/") or "/materials/" in key
        return self.image_url if from_shop and key and self.image_url else None

    # Relationships
    store: Mapped["Store"] = relationship(  # noqa: F821
        "Store",
        back_populates="materials",
        lazy="select",
    )

    def __repr__(self) -> str:
        return (
            f"<Material id={self.id} name={self.name_uz!r} category={self.category!r}>"
        )
