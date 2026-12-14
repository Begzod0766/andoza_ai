"""What a shop may add from the app to the ``materials`` catalogue, kind by kind.

One entry per kind (``SELLER_KINDS``): which ``Material.category`` it becomes, the unit it is sold
in, whether a photo is required, the family it may switch within on an edit, how the estimate
prices it, and the check that turns the submitted form into the row's own fields.

How the estimate prices a kind:

* ``smeta_key`` set — the product is a shop price for a fixed estimate line (``plintus``,
  ``rozetka``, …; ``app.services.smeta_keys``). The row is stored with that key, so the cheapest
  approved one prices the line (``estimate_catalog.pick_cheapest``).
* ``smeta_key`` None — the user picks the product by hand in the Studio (paint, tile, boards):
  the wall or floor it is put on is priced at it, and the median approved product of its
  category (``estimate_key``, ``"finish:<category>"``) stands in where nobody picked one.

Doors and windows (step 2) are picked per opening and priced by the piece, with no stand-in.
Ceiling materials (step 3) carry the key of the ceiling line they price; the film's key is priced
only when picked (its colour and gloss are the user's choice). The steps after them (electrical, plumbing,
plinth/radiator, and the building materials of step 7) add an entry here with its
validator; a fixed ``smeta_key`` is checked against the engine with ``smeta_key_problem``.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Callable

from fastapi import HTTPException, status

from app.models.material import (
    DOOR_KINDS,
    DOOR_USES,
    FILM_FINISHES,
    FRAME_MATERIALS,
    PAINT_FINISHES,
    PLINTH_MATERIALS,
    RADIATOR_MATERIALS,
    TILE_FINISHES,
    TILE_SURFACES,
    WINDOW_OPENINGS,
)
from app.services.smeta import LIGHT_CATALOG_PRICES_UZS
from app.services.smeta_keys import smeta_key_problem
from app.services.towel_rail import RAIL_SIZES


@dataclass(frozen=True)
class KindForm:
    """The kind-specific fields as the seller sent them (None: not sent)."""

    finish: str | None = None
    tile_w_mm: int | None = None
    tile_h_mm: int | None = None
    surface: str | None = None
    thickness_mm: float | None = None
    face_w_mm: int | None = None
    face_h_mm: int | None = None
    color_hex: str | None = None
    pack_qty: float | None = None
    pack_unit: str | None = None
    coverage_m2: float | None = None
    consumption_m2: float | None = None
    brand: str | None = None
    width_mm: int | None = None
    height_mm: int | None = None
    door_kind: str | None = None
    door_use: str | None = None
    window_opening: str | None = None
    frame_material: str | None = None
    glazing: int | None = None
    cable_mm2: float | None = None
    panel_modules: int | None = None
    volume_l: int | None = None
    body_material: str | None = None
    sections: int | None = None
    heat_w: int | None = None
    # The estimate line the product prices, for a kind whose seller picks it (a double socket,
    # a pendant light, 2026-12-14). Not one of the row's own fields: kind_fields sets smeta_key.
    smeta_key: str | None = None


# Every field a kind may own; a kind's validator returns all of them (None for those it does
# not use), so an edit that changes nothing compares equal and no stale field survives.
KIND_FIELDS = tuple(f for f in KindForm.__dataclass_fields__ if f != "smeta_key")


@dataclass(frozen=True)
class SellerKind:
    category: str
    unit: str
    family: str
    photo_required: bool
    validate: Callable[[KindForm], dict]
    smeta_key: str | None = None
    # The fields an edit of an approved row sends back to review, besides category and price.
    reviewed: tuple[str, ...] = ()
    # The estimate keys the seller picks from (electrical, step 4); the pick is the row's smeta_key.
    variants: tuple[str, ...] = ()

    @property
    def estimate_key(self) -> str:
        return self.smeta_key or f"finish:{self.category}"


def bad(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=detail)


def _empty() -> dict:
    return {f: None for f in KIND_FIELDS}


def _one_decimal(v: float) -> float:
    # As Numeric(…, 1) keeps it (half up, like Postgres): compared unrounded, a resent 8.25
    # would differ from the stored 8.3 and re-review an approved row.
    return float(Decimal(str(v)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def _two_decimals(v: float) -> float:
    return float(Decimal(str(v)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _refuse_others(form: KindForm, own: tuple[str, ...], message: str) -> None:
    if any(getattr(form, f) is not None for f in KIND_FIELDS if f not in own):
        raise bad(message)


# --- tile -------------------------------------------------------------------------------------
MIN_TILE_MM, MAX_TILE_MM = 50, 2000
# How the 3D floor shines: glossy tile near a mirror, matte tile rougher.
_TILE_ROUGHNESS = {"glossy": 0.15, "matte": 0.7}


def _tile(form: KindForm) -> dict:
    """A tile needs its finish, size and surface and takes nothing else."""
    if form.thickness_mm is not None:
        raise bad("Kafelda qalinlik bo'lmaydi")
    _refuse_others(form, ("finish", "tile_w_mm", "tile_h_mm", "surface"), "Kafelga bu maydonlar kerak emas")
    if form.finish not in TILE_FINISHES:
        raise bad("finish glossy yoki matte bo'lishi kerak")
    if form.surface not in TILE_SURFACES:
        raise bad("surface pol, devor yoki both bo'lishi kerak")
    w, h = form.tile_w_mm, form.tile_h_mm
    if w is None or h is None:
        raise bad("tile_w_mm va tile_h_mm kerak")
    if not (MIN_TILE_MM <= w <= MAX_TILE_MM and MIN_TILE_MM <= h <= MAX_TILE_MM):
        raise bad("Kafel tomoni 50–2000 mm bo'lishi kerak")
    return {**_empty(), "finish": form.finish, "tile_w_mm": min(w, h), "tile_h_mm": max(w, h),
            "surface": form.surface, "pbr_roughness": _TILE_ROUGHNESS[form.finish]}


# --- parquet / laminate -----------------------------------------------------------------------
MIN_THICKNESS_MM, MAX_THICKNESS_MM = 2, 30
# The floor area a board photo shows (Material.face_w_mm/face_h_mm), mm; as the Studio takes it.
MIN_FACE_MM, MAX_FACE_MM = 50, 5000
_BOARD_ROUGHNESS = 0.5


def _board(form: KindForm) -> dict:
    """A board takes an optional thickness and an optional real floor size of its photo
    (both or neither), so the Studio lays the photo at its size."""
    if form.face_w_mm is not None or form.face_h_mm is not None:
        _refuse_others(form, ("thickness_mm", "face_w_mm", "face_h_mm"),
                       "Parket va laminatda yuza, o'lcham va joy bo'lmaydi")
    else:
        _refuse_others(form, ("thickness_mm",), "Parket va laminatda yuza, o'lcham va joy bo'lmaydi")
    thickness = _one_decimal(form.thickness_mm) if form.thickness_mm is not None else None
    if thickness is not None and not MIN_THICKNESS_MM <= thickness <= MAX_THICKNESS_MM:
        raise bad("Qalinlik 2–30 mm bo'lishi kerak")
    w, h = form.face_w_mm, form.face_h_mm
    if (w is None) != (h is None) or (w is not None and not (
            MIN_FACE_MM <= w <= MAX_FACE_MM and MIN_FACE_MM <= h <= MAX_FACE_MM)):
        raise bad("face_w_mm va face_h_mm birga, 50–5000 mm bo'lishi kerak")
    return {**_empty(), "thickness_mm": thickness, "face_w_mm": w, "face_h_mm": h,
            "pbr_roughness": _BOARD_ROUGHNESS}


# --- paint ------------------------------------------------------------------------------------
PAINT_PACK_UNITS = ("litr", "kg")
MIN_PACK, MAX_PACK = 0.1, 100.0
MIN_COVERAGE_M2, MAX_COVERAGE_M2 = 1.0, 30.0
MAX_BRAND = 80
_HEX = re.compile(r"#[0-9A-Fa-f]{6}")
# How a painted wall shines in 3D: mat, yarim-mat, glyanets.
_PAINT_ROUGHNESS = {"matte": 0.85, "satin": 0.5, "glossy": 0.2}


def _paint(form: KindForm) -> dict:
    """A paint is sold by the can: its colour, finish and the can's size (litres or kg) are
    required; coverage per litre/kg is optional for a litre can and required for a kg one, as
    the estimate's norm is per litre and a kilogram has no litre we could honestly assume."""
    _refuse_others(form, ("color_hex", "finish", "pack_qty", "pack_unit", "coverage_m2", "brand"),
                   "Bo'yoqda o'lcham, joy va qalinlik bo'lmaydi")
    if form.color_hex is None or not _HEX.fullmatch(form.color_hex):
        raise bad("Rang #RRGGBB ko'rinishida bo'lishi kerak")
    if form.finish not in PAINT_FINISHES:
        raise bad("finish matte, satin yoki glossy bo'lishi kerak")
    if form.pack_unit not in PAINT_PACK_UNITS:
        raise bad("Qadoq litr yoki kg bo'lishi kerak")
    if form.pack_qty is None:
        raise bad("Qadoq hajmi kerak")
    pack = _two_decimals(form.pack_qty)
    if not MIN_PACK <= pack <= MAX_PACK:
        raise bad("Qadoq 0.1–100 litr/kg bo'lishi kerak")
    coverage = _two_decimals(form.coverage_m2) if form.coverage_m2 is not None else None
    if coverage is not None and not MIN_COVERAGE_M2 <= coverage <= MAX_COVERAGE_M2:
        raise bad("Sarf 1–30 m² bo'lishi kerak")
    if coverage is None and form.pack_unit == "kg":
        raise bad("Kg qadoqli bo'yoqqa 1 kg necha m² bo'yashi kerak")
    brand = (form.brand or "").strip() or None
    if brand is not None and len(brand) > MAX_BRAND:
        raise bad("Brend 80 belgidan oshmasin")
    return {**_empty(), "color_hex": form.color_hex.upper(), "finish": form.finish, "pack_qty": pack,
            "pack_unit": form.pack_unit, "coverage_m2": coverage, "brand": brand,
            "pbr_roughness": _PAINT_ROUGHNESS[form.finish]}


# --- doors and windows -----------------------------------------------------------------------
# The product's size, mm: a door 300–3000 wide (a double door) and 1500–3000 high; a window
# 300–3000 each way. The Studio offers it on openings within 100 mm of that size.
DOOR_W_MM, DOOR_H_MM = (300, 3000), (1500, 3000)
WINDOW_W_MM, WINDOW_H_MM = (300, 3000), (300, 3000)
_DOOR_ROUGHNESS = 0.5
_WINDOW_ROUGHNESS = 0.3


def _colour_and_brand(form: KindForm) -> tuple[str | None, str | None]:
    colour = form.color_hex or None
    if colour is not None and not _HEX.fullmatch(colour):
        raise bad("Rang #RRGGBB ko'rinishida bo'lishi kerak")
    brand = (form.brand or "").strip() or None
    if brand is not None and len(brand) > MAX_BRAND:
        raise bad("Brend 80 belgidan oshmasin")
    return (colour.upper() if colour else None), brand


def _size(form: KindForm, w_range: tuple[int, int], h_range: tuple[int, int]) -> tuple[int, int]:
    w, h = form.width_mm, form.height_mm
    if w is None or h is None:
        raise bad("width_mm va height_mm kerak")
    if not (w_range[0] <= w <= w_range[1] and h_range[0] <= h <= h_range[1]):
        raise bad("O'lcham chegaradan tashqarida")
    return w, h


def _door(form: KindForm) -> dict:
    """A door: its size, how it opens and whether it is an interior or an entrance door;
    colour and brand optional."""
    _refuse_others(form, ("width_mm", "height_mm", "door_kind", "door_use", "color_hex", "brand"),
                   "Eshikka bu maydonlar kerak emas")
    w, h = _size(form, DOOR_W_MM, DOOR_H_MM)
    if form.door_kind not in DOOR_KINDS:
        raise bad("door_kind hinged, double_hinged, sliding yoki double_sliding bo'lishi kerak")
    if form.door_use not in DOOR_USES:
        raise bad("door_use ichki yoki kirish bo'lishi kerak")
    colour, brand = _colour_and_brand(form)
    return {**_empty(), "width_mm": w, "height_mm": h, "door_kind": form.door_kind, "door_use": form.door_use,
            "color_hex": colour, "brand": brand, "pbr_roughness": _DOOR_ROUGHNESS}


def _window(form: KindForm) -> dict:
    """A window: its size, opening scheme, frame material and panes (1–3); colour and brand
    optional."""
    _refuse_others(form, ("width_mm", "height_mm", "window_opening", "frame_material", "glazing", "color_hex", "brand"),
                   "Derazaga bu maydonlar kerak emas")
    w, h = _size(form, WINDOW_W_MM, WINDOW_H_MM)
    if form.window_opening not in WINDOW_OPENINGS:
        raise bad("window_opening fixed, casement, tilt_turn yoki sliding bo'lishi kerak")
    if form.frame_material not in FRAME_MATERIALS:
        raise bad("frame_material pvc, aluminum yoki wood bo'lishi kerak")
    if form.glazing not in (1, 2, 3):
        raise bad("glazing 1, 2 yoki 3 bo'lishi kerak")
    colour, brand = _colour_and_brand(form)
    return {**_empty(), "width_mm": w, "height_mm": h, "window_opening": form.window_opening,
            "frame_material": form.frame_material, "glazing": form.glazing, "color_hex": colour, "brand": brand,
            "pbr_roughness": _WINDOW_ROUGHNESS}


# --- ceiling materials (step 3) ---------------------------------------------------------------
# A gypsum board sheet, mm (1200×2500 is the common one; 600 and 1500 wide exist).
BOARD_W_MM, BOARD_H_MM = (500, 1500), (1500, 4000)
BOARD_THICKNESS_MM = (6, 25)
# A piece's length, m: profile 3–4 m, an LED roll 5–50 m, a cornice strip 2 m. A shop selling
# by the metre enters 1 m.
PROFILE_M, STRIP_M, CORNICE_M = (0.5, 6.0), (0.5, 100.0), (0.5, 4.0)
# How the 3D ceiling shines: as lib/ceilingDesigns.ceilingSlabFinish draws the film.
_FILM_ROUGHNESS = {"matte": 0.8, "glossy": 0.12}
_CEILING_PART_ROUGHNESS = 0.6


def _brand(form: KindForm) -> str | None:
    brand = (form.brand or "").strip() or None
    if brand is not None and len(brand) > MAX_BRAND:
        raise bad("Brend 80 belgidan oshmasin")
    return brand


def _film(form: KindForm) -> dict:
    """A stretch film, sold per m²: its finish and colour are required (the Studio shows both)."""
    _refuse_others(form, ("finish", "color_hex", "brand"), "Natyajnoy plyonkaga bu maydonlar kerak emas")
    if form.finish not in FILM_FINISHES:
        raise bad("finish matte yoki glossy bo'lishi kerak")
    if form.color_hex is None or not _HEX.fullmatch(form.color_hex):
        raise bad("Rang #RRGGBB ko'rinishida bo'lishi kerak")
    return {**_empty(), "finish": form.finish, "color_hex": form.color_hex.upper(), "brand": _brand(form),
            "pbr_roughness": _FILM_ROUGHNESS[form.finish]}


def _gypsum_board(form: KindForm) -> dict:
    """A gypsum board, sold by the sheet: its size (the sheet's area is what the estimate buys
    by) and an optional thickness. The pack (m² per sheet) is worked out from the size, so a
    stored one coming back on an edit is ignored."""
    if form.pack_unit not in (None, "m2"):
        raise bad("Gipsokarton list bilan sotiladi")
    _refuse_others(form, ("width_mm", "height_mm", "thickness_mm", "brand", "pack_qty", "pack_unit"),
                   "Gipsokartonga bu maydonlar kerak emas")
    w, h = _size(form, BOARD_W_MM, BOARD_H_MM)
    thickness = _one_decimal(form.thickness_mm) if form.thickness_mm is not None else None
    if thickness is not None and not BOARD_THICKNESS_MM[0] <= thickness <= BOARD_THICKNESS_MM[1]:
        raise bad("Qalinlik 6–25 mm bo'lishi kerak")
    return {**_empty(), "width_mm": w, "height_mm": h, "thickness_mm": thickness,
            "pack_qty": _two_decimals(w * h / 1_000_000), "pack_unit": "m2", "brand": _brand(form),
            "pbr_roughness": _CEILING_PART_ROUGHNESS}


def _length_kind(bounds: tuple[float, float], with_colour: bool, refuse: str, out_of_range: str
                 ) -> Callable[[KindForm], dict]:
    """A piece of a known length in metres (profile, LED strip roll, cornice strip)."""

    def validate(form: KindForm) -> dict:
        if form.pack_unit not in (None, "m"):
            raise bad("Uzunlik metrda bo'lishi kerak")
        own = ("pack_qty", "pack_unit", "brand", *(("color_hex",) if with_colour else ()))
        _refuse_others(form, own, refuse)
        if form.pack_qty is None:
            raise bad("Uzunlik kerak")
        length = _two_decimals(form.pack_qty)
        if not bounds[0] <= length <= bounds[1]:
            raise bad(out_of_range)
        colour = None
        if with_colour:
            colour, _ = _colour_and_brand(form)
        return {**_empty(), "pack_qty": length, "pack_unit": "m", "color_hex": colour, "brand": _brand(form),
                "pbr_roughness": _CEILING_PART_ROUGHNESS}

    return validate


# --- electrical (step 4) ---------------------------------------------------------------------
SOCKET_KEYS = ("rozetka", "rozetka_2", "rozetka_media", "rozetka_kuch", "rozetka_ip44")
SWITCH_KEYS = ("vyklyuchatel", "vyklyuchatel_2")
# The Studio's 13 light types (frontend lib/lightCatalog.ts), as the estimate prices them.
LIGHT_VARIANT_KEYS = tuple(f"light:{t}" for t in LIGHT_CATALOG_PRICES_UZS)
# A 3-core cable's core section, mm². 3×6 is the cooker's own 32 A line (smeta "kabel_kuch");
# the rest is the room's ordinary wiring ("kabel").
CABLE_SECTIONS_MM2 = (1.5, 2.5, 4.0, 6.0)
COOKER_CABLE_MM2 = 6.0
PANEL_MODULES = (2, 72)
_DEVICE_ROUGHNESS = 0.4


def _variant_device(variants: tuple[str, ...], refuse: str) -> Callable[[KindForm], dict]:
    """A device the seller says the variant of (a double socket, a 2-key switch, a pendant
    light); colour and brand optional."""

    def validate(form: KindForm) -> dict:
        _refuse_others(form, ("color_hex", "brand"), refuse)
        if form.smeta_key not in variants:
            raise bad("Turini tanlang")
        colour, brand = _colour_and_brand(form)
        return {**_empty(), "color_hex": colour, "brand": brand, "smeta_key": form.smeta_key,
                "pbr_roughness": _DEVICE_ROUGHNESS}

    return validate


def _cable(form: KindForm) -> dict:
    """A cable sold per metre: its core section says which estimate line it prices."""
    _refuse_others(form, ("cable_mm2", "brand"), "Kabelga bu maydonlar kerak emas")
    if form.cable_mm2 is None:
        raise bad("Kabel kesimi kerak")
    section = _one_decimal(form.cable_mm2)
    if section not in CABLE_SECTIONS_MM2:
        raise bad("Kabel kesimi 1.5, 2.5, 4 yoki 6 mm² bo'lishi kerak")
    return {**_empty(), "cable_mm2": section, "brand": _brand(form),
            "smeta_key": "kabel_kuch" if section == COOKER_CABLE_MM2 else "kabel",
            "pbr_roughness": _DEVICE_ROUGHNESS}


def _panel(form: KindForm) -> dict:
    """A distribution panel: its module count (2–72)."""
    _refuse_others(form, ("panel_modules", "brand"), "Shchitga bu maydonlar kerak emas")
    if form.panel_modules is None or not PANEL_MODULES[0] <= form.panel_modules <= PANEL_MODULES[1]:
        raise bad("Shchit modullari 2–72 bo'lishi kerak")
    return {**_empty(), "panel_modules": form.panel_modules, "brand": _brand(form),
            "pbr_roughness": _DEVICE_ROUGHNESS}


# --- plumbing (step 5) -----------------------------------------------------------------------
MIXER_KEYS = ("smesitel_rakovina", "smesitel_oshxona", "smesitel_vanna", "smesitel_dush", "smesitel_bide")
# A fixture's trap, a tray-less shower's floor drain, a toilet's pan connector, a machine's outlet trap.
TRAP_KEYS = ("sifon_rakovina", "sifon_oshxona", "sifon_vanna", "sifon_dush", "trap_pol", "gofra_unitaz",
             "sifon_kir", "sifon_idish")
RAIL_KEYS = ("sochiq_quritgich", "sochiq_quritgich_el")
# A machine's tap, a hose, a collector and the water inlet unit's parts.
PART_KEYS = ("kran_kir", "kran_idish", "podvodka", "kollektor", "hisoblagich_suv", "filtr_suv", "reduktor",
             "klapan_teskari")
# The Studio's rail sizes (towel_rail.RAIL_SIZES), width × height mm: the product's size reads true in 3D.
RAIL_SIZES_MM = tuple(tuple(int(v) for v in size.split("x")) for size in RAIL_SIZES)
HEATER_LITRES = (10, 300)
_METAL_ROUGHNESS = 0.25


def _variant_part(variants: tuple[str, ...], with_colour: bool, refuse: str) -> Callable[[KindForm], dict]:
    """A plumbing part the seller says the variant of (a kitchen mixer, a bath trap, a reducer);
    a mixer has a colour (chrome, black, gold), the rest only a brand."""
    own = ("color_hex", "brand") if with_colour else ("brand",)

    def validate(form: KindForm) -> dict:
        _refuse_others(form, own, refuse)
        if form.smeta_key not in variants:
            raise bad("Turini tanlang")
        colour, brand = _colour_and_brand(form)
        return {**_empty(), "color_hex": colour, "brand": brand, "smeta_key": form.smeta_key,
                "pbr_roughness": _METAL_ROUGHNESS}

    return validate


def _towel_rail(form: KindForm) -> dict:
    """A towel rail: heated by water or electric (its key), one of the Studio's sizes, a colour."""
    _refuse_others(form, ("width_mm", "height_mm", "color_hex", "brand"), "Sochiq quritgichga bu maydonlar kerak emas")
    if form.smeta_key not in RAIL_KEYS:
        raise bad("Turini tanlang")
    if (form.width_mm, form.height_mm) not in RAIL_SIZES_MM:
        raise bad("Sochiq quritgich o'lchami 500×500, 500×600, 500×800, 600×800 yoki 600×1000 mm bo'lishi kerak")
    colour, brand = _colour_and_brand(form)
    return {**_empty(), "width_mm": form.width_mm, "height_mm": form.height_mm, "color_hex": colour,
            "brand": brand, "smeta_key": form.smeta_key, "pbr_roughness": _METAL_ROUGHNESS}


def _water_heater(form: KindForm) -> dict:
    """A water heater: its tank in litres (10–300)."""
    _refuse_others(form, ("volume_l", "brand"), "Boylerga bu maydonlar kerak emas")
    if form.volume_l is None or not HEATER_LITRES[0] <= form.volume_l <= HEATER_LITRES[1]:
        raise bad("Boyler hajmi 10–300 litr bo'lishi kerak")
    return {**_empty(), "volume_l": form.volume_l, "brand": _brand(form), "pbr_roughness": _METAL_ROUGHNESS}


def _wc_frame(form: KindForm) -> dict:
    """A wall-hung toilet's frame: nothing but a brand."""
    _refuse_others(form, ("brand",), "Installyatsiyaga bu maydonlar kerak emas")
    return {**_empty(), "brand": _brand(form), "pbr_roughness": _METAL_ROUGHNESS}


# --- skirting boards and radiators (step 6) ---------------------------------------------------
# A plinth's height × thickness, mm: the Studio's skirting sliders (lib/trimProfiles
# TRIM_HEIGHT_RANGE_MM / TRIM_WIDTH_RANGE_MM), so the picked board reads true in 3D. A piece's
# length, m (a shop selling by the metre enters 1).
PLINTH_H_MM, PLINTH_T_MM, PLINTH_M = (30, 200), (10, 40), (0.5, 4.0)
# A sectional radiator's sections as the piece is sold (the Studio's 1–40); a steel panel's size, mm;
# the heat output, W.
RADIATOR_SECTIONS = (1, 40)
PANEL_W_MM, PANEL_H_MM = (300, 3000), (200, 1000)
HEAT_W = (50, 10_000)
SECTIONAL_RADIATORS = ("aluminum", "bimetal")
_PLINTH_ROUGHNESS = 0.5


def _plinth(form: KindForm) -> dict:
    """A skirting board: its body, height × thickness and a piece's length; colour and brand optional."""
    if form.pack_unit not in (None, "m"):
        raise bad("Uzunlik metrda bo'lishi kerak")
    _refuse_others(form, ("body_material", "width_mm", "height_mm", "pack_qty", "pack_unit", "color_hex", "brand"),
                   "Plintusga bu maydonlar kerak emas")
    if form.body_material not in PLINTH_MATERIALS:
        raise bad("Plintus materiali mdf, pvc, wood, aluminum yoki polyurethane bo'lishi kerak")
    if form.width_mm is None or form.height_mm is None:
        raise bad("Plintus balandligi va qalinligi kerak")
    if not (PLINTH_H_MM[0] <= form.height_mm <= PLINTH_H_MM[1] and PLINTH_T_MM[0] <= form.width_mm <= PLINTH_T_MM[1]):
        raise bad("Plintus balandligi 30–200 mm, qalinligi 10–40 mm bo'lishi kerak")
    if form.pack_qty is None:
        raise bad("Uzunlik kerak")
    length = _two_decimals(form.pack_qty)
    if not PLINTH_M[0] <= length <= PLINTH_M[1]:
        raise bad("Plintus uzunligi 0.5–4 m bo'lishi kerak")
    colour, brand = _colour_and_brand(form)
    return {**_empty(), "body_material": form.body_material, "width_mm": form.width_mm,
            "height_mm": form.height_mm, "pack_qty": length, "pack_unit": "m", "color_hex": colour,
            "brand": brand, "pbr_roughness": _PLINTH_ROUGHNESS}


def _radiator(form: KindForm) -> dict:
    """A radiator: aluminium or bimetal with its sections (as sold), or a steel panel with its size;
    heat output, colour and brand optional."""
    if form.body_material not in RADIATOR_MATERIALS:
        raise bad("Radiator materiali aluminum, bimetal yoki steel bo'lishi kerak")
    sectional = form.body_material in SECTIONAL_RADIATORS
    own = ("body_material", "heat_w", "color_hex", "brand",
           *(("sections",) if sectional else ("width_mm", "height_mm")))
    _refuse_others(form, own, "Radiatorga bu maydonlar kerak emas")
    sections = w = h = None
    if sectional:
        if form.sections is None or not RADIATOR_SECTIONS[0] <= form.sections <= RADIATOR_SECTIONS[1]:
            raise bad("Radiator seksiyalari 1–40 bo'lishi kerak")
        sections = form.sections
    else:
        w, h = _size(form, PANEL_W_MM, PANEL_H_MM)
    if form.heat_w is not None and not HEAT_W[0] <= form.heat_w <= HEAT_W[1]:
        raise bad("Issiqlik quvvati 50–10000 Vt bo'lishi kerak")
    colour, brand = _colour_and_brand(form)
    return {**_empty(), "body_material": form.body_material, "sections": sections, "width_mm": w, "height_mm": h,
            "heat_w": form.heat_w, "color_hex": colour, "brand": brand, "pbr_roughness": _METAL_ROUGHNESS}


# --- building materials (step 7) --------------------------------------------------------------
# A mix bought by the pack (a bag, a bucket, a can): the pack's size and, optionally, how much of its
# unit one m² takes (the estimate's norm otherwise). The ranges are what the products really come in.
MIX_KG = (1.0, 60.0)
GROUT_KG = (0.5, 60.0)
SCREED_KG = (5.0, 60.0)
PRIMER_LITRES = (1.0, 30.0)
TAPE_M = (1.0, 100.0)
# Consumption per m², in the pack's unit: plaster for a 10 mm layer (as the norm is), a litre primer in l/m².
CONSUMPTION = {"suvoq": (3.0, 20.0), "shpatlyovka": (0.3, 5.0), "grunt": (0.03, 1.0), "plitka_yelimi": (1.0, 10.0),
               "zatirka": (0.05, 2.0), "gidro_mastika": (0.3, 5.0)}
_MIX_ROUGHNESS = 0.8


def _three_decimals(v: float) -> float:
    return float(Decimal(str(v)).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP))


def _mix(key: str, kg: tuple[float, float], *, litres: bool = False, with_colour: bool = False,
         with_consumption: bool = True) -> Callable[[KindForm], dict]:
    """A mix sold by the pack in kg (a primer also in litres, which must then say its l/m²: a kilogram
    of it has no litre we could honestly assume)."""
    units = ("kg", "litr") if litres else ("kg",)
    own = ("pack_qty", "pack_unit", "brand", *(("consumption_m2",) if with_consumption else ()),
           *(("color_hex",) if with_colour else ()))

    def validate(form: KindForm) -> dict:
        _refuse_others(form, own, "Bu materialga bu maydonlar kerak emas")
        if form.pack_unit not in units:
            raise bad("Qadoq litr yoki kg bo'lishi kerak" if litres else "Qadoq kg bo'lishi kerak")
        if form.pack_qty is None:
            raise bad("Qadoq hajmi kerak")
        pack = _two_decimals(form.pack_qty)
        low, high = PRIMER_LITRES if form.pack_unit == "litr" else kg
        if not low <= pack <= high:
            raise bad("Qadoq hajmi chegaradan tashqarida")
        consumption = _three_decimals(form.consumption_m2) if form.consumption_m2 is not None else None
        if consumption is not None:
            c_low, c_high = CONSUMPTION[key]
            if not c_low <= consumption <= c_high:
                raise bad("1 m² ga sarf chegaradan tashqarida")
        elif form.pack_unit == "litr":
            raise bad("Litrli gruntga 1 m² ga necha litr ketishi kerak")
        colour, brand = _colour_and_brand(form) if with_colour else (None, _brand(form))
        return {**_empty(), "pack_qty": pack, "pack_unit": form.pack_unit, "consumption_m2": consumption,
                "color_hex": colour, "brand": brand, "pbr_roughness": _MIX_ROUGHNESS}

    return validate


def _tape(form: KindForm) -> dict:
    """Waterproofing tape, sold by the roll: its length in metres."""
    if form.pack_unit not in (None, "m"):
        raise bad("Uzunlik metrda bo'lishi kerak")
    _refuse_others(form, ("pack_qty", "pack_unit", "brand"), "Bu materialga bu maydonlar kerak emas")
    if form.pack_qty is None:
        raise bad("Uzunlik kerak")
    length = _two_decimals(form.pack_qty)
    if not TAPE_M[0] <= length <= TAPE_M[1]:
        raise bad("Lenta uzunligi 1–100 m bo'lishi kerak")
    return {**_empty(), "pack_qty": length, "pack_unit": "m", "brand": _brand(form), "pbr_roughness": _MIX_ROUGHNESS}


def _priced_by_unit(form: KindForm) -> dict:
    """Glass backsplash per m², silicone per tube: a colour and a brand, nothing else."""
    _refuse_others(form, ("color_hex", "brand"), "Bu materialga bu maydonlar kerak emas")
    colour, brand = _colour_and_brand(form)
    return {**_empty(), "color_hex": colour, "brand": brand, "pbr_roughness": _MIX_ROUGHNESS}


_PACK_REVIEWED = ("pack_qty", "pack_unit", "consumption_m2")


def _building(key: str, unit: str, validate: Callable[[KindForm], dict], reviewed=_PACK_REVIEWED) -> SellerKind:
    return SellerKind(key, unit, key, False, validate, smeta_key=key, reviewed=reviewed)


BUILDING_KINDS: dict[str, SellerKind] = {
    "suvoq": _building("suvoq", "qop", _mix("suvoq", MIX_KG)),
    "shpatlyovka": _building("shpatlyovka", "qop", _mix("shpatlyovka", MIX_KG)),
    "grunt": _building("grunt", "dona", _mix("grunt", MIX_KG, litres=True)),
    "plitka_yelimi": _building("plitka_yelimi", "qop", _mix("plitka_yelimi", MIX_KG)),
    "zatirka": _building("zatirka", "dona", _mix("zatirka", GROUT_KG, with_colour=True)),
    "gidro_mastika": _building("gidro_mastika", "dona", _mix("gidro_mastika", MIX_KG)),
    "gidro_lenta": _building("gidro_lenta", "rulon", _tape, reviewed=("pack_qty",)),
    "skinali": _building("skinali", "m2", _priced_by_unit, reviewed=()),
    # The screed norm is per cm of thickness (extra_works): a product's own rate is not asked.
    "styajka": _building("styajka", "dona", _mix("styajka", SCREED_KG, with_consumption=False),
                         reviewed=("pack_qty", "pack_unit")),
    "silikon": _building("silikon", "dona", _priced_by_unit, reviewed=()),
}


_TILE_REVIEWED = ("finish", "tile_w_mm", "tile_h_mm", "surface")
_BOARD_REVIEWED = ("thickness_mm", "face_w_mm", "face_h_mm")

SELLER_KINDS: dict[str, SellerKind] = {
    "plitka": SellerKind("plitka", "m2", "tile", True, _tile, reviewed=_TILE_REVIEWED),
    "parket": SellerKind("parket", "m2", "board", True, _board, reviewed=_BOARD_REVIEWED),
    "laminat": SellerKind("laminat", "m2", "board", True, _board, reviewed=_BOARD_REVIEWED),
    "boyoq": SellerKind("boyoq", "dona", "paint", False, _paint,
                        reviewed=("color_hex", "finish", "pack_qty", "pack_unit", "coverage_m2")),
    # Picked by hand on an opening in the Studio and priced per piece; no stand-in price for an
    # opening nobody picked one for (smeta._opening_product_lines).
    "eshik": SellerKind("eshik", "dona", "door", True, _door,
                        reviewed=("width_mm", "height_mm", "door_kind", "door_use")),
    "deraza": SellerKind("deraza", "dona", "window", True, _window,
                         reviewed=("width_mm", "height_mm", "window_opening", "frame_material", "glazing")),
    # Ceiling materials (step 3): each prices its own ceiling line (smeta_key = category). The
    # Studio lists show them as text with a swatch, so a photo is optional.
    "natyajnoy": SellerKind("natyajnoy", "m2", "film", False, _film, smeta_key="natyajnoy",
                            reviewed=("finish", "color_hex")),
    "gipsokarton": SellerKind("gipsokarton", "dona", "gypsum_board", False, _gypsum_board, smeta_key="gipsokarton",
                              reviewed=("width_mm", "height_mm", "thickness_mm", "pack_qty")),
    "profil": SellerKind("profil", "dona", "profile", False, _length_kind(
        PROFILE_M, False, "Profilga bu maydonlar kerak emas", "Profil uzunligi 0.5–6 m bo'lishi kerak"),
                         smeta_key="profil", reviewed=("pack_qty",)),
    "led_lenta": SellerKind("led_lenta", "dona", "led_strip", False, _length_kind(
        STRIP_M, False, "LED lentaga bu maydonlar kerak emas", "LED lenta uzunligi 0.5–100 m bo'lishi kerak"),
                            smeta_key="led_lenta", reviewed=("pack_qty",)),
    "galtel": SellerKind("galtel", "dona", "cornice", False, _length_kind(
        CORNICE_M, True, "Galtelga bu maydonlar kerak emas", "Galtel uzunligi 0.5–4 m bo'lishi kerak"),
                         smeta_key="galtel", reviewed=("pack_qty",)),
    # Electrical (step 4): the seller picks the variant (the estimate line); a cable's follows its
    # section. The Studio lists show text with a swatch, so a photo is optional.
    "rozetka": SellerKind("rozetka", "dona", "socket", False,
                          _variant_device(SOCKET_KEYS, "Rozetkaga bu maydonlar kerak emas"),
                          reviewed=("smeta_key",), variants=SOCKET_KEYS),
    "vyklyuchatel": SellerKind("vyklyuchatel", "dona", "switch", False,
                               _variant_device(SWITCH_KEYS, "Kalitga bu maydonlar kerak emas"),
                               reviewed=("smeta_key",), variants=SWITCH_KEYS),
    "kabel": SellerKind("kabel", "m", "cable", False, _cable, reviewed=("cable_mm2", "smeta_key")),
    "shchit": SellerKind("shchit", "dona", "panel", False, _panel, smeta_key="shchit", reviewed=("panel_modules",)),
    "chiroq": SellerKind("chiroq", "dona", "light", False,
                         _variant_device(LIGHT_VARIANT_KEYS, "Chiroqqa bu maydonlar kerak emas"),
                         reviewed=("smeta_key",), variants=LIGHT_VARIANT_KEYS),
    # Plumbing parts (step 5): the seller picks the variant (the estimate line); a rail has one of the
    # Studio's sizes, a heater its tank. Photo optional, as the Studio lists show text.
    "smesitel": SellerKind("smesitel", "dona", "mixer", False,
                           _variant_part(MIXER_KEYS, True, "Smesitelga bu maydonlar kerak emas"),
                           reviewed=("smeta_key",), variants=MIXER_KEYS),
    "sifon": SellerKind("sifon", "dona", "trap", False,
                        _variant_part(TRAP_KEYS, False, "Sifonga bu maydonlar kerak emas"),
                        reviewed=("smeta_key",), variants=TRAP_KEYS),
    "sochiq_quritgich": SellerKind("sochiq_quritgich", "dona", "towel_rail", False, _towel_rail,
                                   reviewed=("smeta_key", "width_mm", "height_mm"), variants=RAIL_KEYS),
    "boyler": SellerKind("boyler", "dona", "water_heater", False, _water_heater, smeta_key="boyler",
                         reviewed=("volume_l",)),
    "installyatsiya": SellerKind("installyatsiya", "dona", "wc_frame", False, _wc_frame, smeta_key="installyatsiya"),
    "santex_qism": SellerKind("santex_qism", "dona", "plumbing_part", False,
                              _variant_part(PART_KEYS, False, "Bu qismga bu maydonlar kerak emas"),
                              reviewed=("smeta_key",), variants=PART_KEYS),
    # Skirting boards and radiators (step 6). A plinth prices the skirting line (a pick, else the
    # cheapest); a radiator prices the room's radiators only when the user picks it (its type is
    # theirs to choose, as a stretch film's colour is). Photo optional, as the Studio lists show text.
    "plintus": SellerKind("plintus", "dona", "plinth", False, _plinth, smeta_key="plintus",
                          reviewed=("body_material", "width_mm", "height_mm", "pack_qty")),
    "radiator": SellerKind("radiator", "dona", "radiator", False, _radiator, smeta_key="radiator",
                           reviewed=("body_material", "sections", "width_mm", "height_mm")),
    # Building materials (step 7): each prices the estimate line it is named after (a pick, else the
    # cheapest, else the norm), whole packs at the shop's pack price.
    **BUILDING_KINDS,
}


def seller_kind(name: str | None) -> SellerKind | None:
    return SELLER_KINDS.get(name or "")


def kind_fields(kind: SellerKind, form: KindForm) -> dict:
    """The row's own fields for *form* (unit and smeta_key included), or a 422."""
    fields = kind.validate(form)
    if "smeta_key" in fields:
        # Picked by the seller (a variant) or following the product (a cable's section).
        key = fields.pop("smeta_key")
    else:
        key = kind.smeta_key
        if form.smeta_key not in (None, key):
            raise bad("Bu mahsulotga smeta kaliti tanlanmaydi")
    if key is not None:
        problem = smeta_key_problem(key, kind.unit, fields.get("pack_qty"), fields.get("pack_unit"))
        if problem:
            raise bad(problem)
    return {**fields, "unit": kind.unit, "smeta_key": key}
