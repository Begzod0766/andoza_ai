"""Designed floors, galtel, door/window installation and opening products, tile floors.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import math
import re
from typing import TYPE_CHECKING

from app.services.smeta.constants import (
    FINISH_STAND_IN_NOTE,
    GALTEL_PIECE_M,
    GALTEL_PIECE_PRICE_UZS,
    TILE_WASTE,
    WALL_TILE_NORM_NOTE,
)
from app.services.smeta.models import ComputedLine
from app.services.smeta.helpers import (
    _design_state,
    _finish_work_line,
    _float,
    _floor_covering_area_m2,
    _make_line,
    _named,
    _pack_of,
    _shop,
    _SOLD_BY_PACK_UNITS,
    _source,
    _tile_boxes,
    _to_metres,
)
from app.services.smeta.furniture import furniture_catalog_key
from app.services.smeta.tiles import door_model_counts, _floor_tile_size, _openings, _tile_stand_in, _uuid_text
from app.services.smeta.finishes import _laminate_lines, _skirting_lines

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.norm import Norm
    from app.models.room import Room


# floorType (the studio's) -> how it is laid and priced, and the shop finishes to price it
# from, best first. Concrete is not bought, so it has no entry.
# The median of every board floor the shops sell, laminate and parquet together
# (app.services.estimate_catalog). The studio's «Parket» lays the same boards as «Laminat»
# (frontend lib/parquetBoards), and the shops' parquet alone is mostly premium: its median
# was a HARO board at 1 068 000 so'm/m², half to nearly all of a room's estimate (phone QA
# 2026-12 K11). No one product of the pool is what the user chose, so the line names none.
BOARD_FLOOR_KEY = "finish:board"
PARQUET_AVG_LABEL = "Parket (o'rtacha narx)"

_DESIGNED_FLOORS: dict[str, tuple[str, tuple[str, ...]]] = {
    "laminate": ("laminat", ("finish:laminat",)),
    "parquet": ("laminat", (BOARD_FLOOR_KEY, "finish:parket", "finish:laminat")),
    "tile": ("plitka", ("finish:plitka",)),
}


def _norm_floor_tile_line(room: "Room") -> ComputedLine:
    """A tile floor when no shop sells tile: the tile at the norm price, approximate, so that the
    estimate does not list the laying work with nothing to lay."""
    from app.services.tile_work import load_tile_norms

    area = _floor_covering_area_m2(room)
    qty = math.ceil(area * TILE_WASTE * 100) / 100.0
    return _make_line(
        label="Pol plitkasi", formula=f"{area:.2f} m² × {TILE_WASTE:.2f} (chiqindi) = {qty:.2f} m²",
        qty=qty, unit="m²", price_uzs=int(load_tile_norms()["wall_tile_m2_uzs"]), category="plitka",
        is_approximate=True, warning=WALL_TILE_NORM_NOTE,
    )


def _designed_floor_lines(
    room: "Room", norms_map: "dict[str, Norm]", catalog: "dict[str, Material]",
) -> list[ComputedLine]:
    """A floor chosen by type in the studio (the AI designer and the ready-made styles do
    this) with no shop product behind it: priced from the median shop product of that
    kind, flagged approximate, with its skirting. Without any such product only the
    skirting is listed. A floor nobody chose (floorConfigured not true) adds nothing."""
    ds = _design_state(room)
    if ds.get("floorConfigured") is not True or _float(room.floor_area) <= 0:
        return []
    laid = _DESIGNED_FLOORS.get(str(ds.get("floorType") or ""))
    if laid is None:
        return []
    kind, keys = laid
    named = True
    if kind == "plitka":
        stand_in, named = _tile_stand_in(catalog, [_floor_tile_size(room)], "pol")
    else:
        key = next((k for k in keys if catalog.get(k) is not None), None)
        stand_in = catalog[key] if key else None
        named = key != BOARD_FLOOR_KEY
    if stand_in is None:
        plinth = _skirting_lines(room, norms_map, catalog.get("plintus"), tile_floor=kind == "plitka")
        return [_norm_floor_tile_line(room), *plinth] if kind == "plitka" else plinth
    if kind == "plitka":
        lines = _tile_lines(room, stand_in, norms_map, catalog.get("plintus"))
    else:
        norm = norms_map.get("laminat") or norms_map.get("parket")
        lines = _laminate_lines(room, stand_in, norm, norms_map, catalog.get("plintus"))
    lines[0].is_approximate = True
    lines[0].warning = FINISH_STAND_IN_NOTE
    if not named:
        # The median of every tile (or board floor) in the shops: no one of them is what the user chose.
        lines[0].label = "Pol plitkasi (o'rtacha narx)" if kind == "plitka" else PARQUET_AVG_LABEL
        lines[0].material_id = None
        lines[0].store_name = lines[0].store_id = lines[0].image_url = None
    elif lines[0].store_name is None:
        src = _source(stand_in)
        lines[0].store_name, lines[0].store_id = src["store_name"], src["store_id"]
        lines[0].image_url = lines[0].image_url or src["image_url"]
    return lines


def _galtel_line(room: "Room", material: "Material | None" = None) -> ComputedLine | None:
    """Ceiling cornice (galtel): the whole perimeter, doors included (it runs above them).
    Only when the studio draws one: designState.cornice is an object with a profile id; a
    plain absence or null means none. Priced from the shop's "galtel" product (by the metre,
    or in strips of a known length), otherwise from a standard strip, flagged approximate."""
    cornice = _design_state(room).get("cornice")
    perimeter = _float(room.perimeter)
    if not isinstance(cornice, dict) or not cornice.get("id") or perimeter <= 0:
        return None
    profile = re.sub(r"^([a-z]+)(\d+)$", lambda m: f"{m.group(1).upper()} {m.group(2)}", str(cornice["id"]))
    working = f"Perimetr {perimeter:.2f} m"

    if material is not None and str(getattr(material, "unit", "")) == "m":
        metres = math.ceil(perimeter)
        return _make_line(
            label=f"Galtel: {material.name_uz}", formula=f"{working} → {metres} m",
            qty=metres, unit="m", price_uzs=int(material.price_uzs), category="shift",
            is_approximate=False, **_shop(material),
        )
    strip_m = _pack_of(material, "m")
    if strip_m and str(getattr(material, "unit", "")) in _SOLD_BY_PACK_UNITS:
        pieces = math.ceil(perimeter / strip_m)
        return _make_line(
            label=f"Galtel: {_named(material.name_uz, f'{strip_m:g} m')}",
            formula=f"{working} ÷ {strip_m:g} m → {pieces} dona",
            qty=pieces, unit="dona", price_uzs=int(material.price_uzs), category="shift",
            is_approximate=False, **_shop(material),
        )

    pieces = math.ceil(perimeter / GALTEL_PIECE_M)
    return _make_line(
        label=f"Galtel {profile} ({GALTEL_PIECE_M:g} m dona)",
        formula=f"{working} ÷ {GALTEL_PIECE_M:g} m → {pieces} dona",
        qty=pieces, unit="dona", price_uzs=GALTEL_PIECE_PRICE_UZS, category="shift",
        is_approximate=True,
        warning="Taxminiy narx — galtel do'kondan tanlanmagan, bozordagi o'rtacha 2 m polosa narxi olindi.",
    )


def _galtel_work_line(room: "Room") -> ComputedLine | None:
    """«Ish: galtel o'rnatish» (2026-12-05): the whole perimeter, as _galtel_line lays it, only
    when the studio draws a cornice."""
    cornice = _design_state(room).get("cornice")
    if not isinstance(cornice, dict) or not cornice.get("id"):
        return None
    return _finish_work_line("Ish: galtel o'rnatish", _float(room.perimeter), "m", "work_galtel_m_uzs", "shift")


# Openings that are fitted with a window frame: a window, and a balcony door (a glazed unit too).
_WINDOW_LIKE = ("deraza", "balkon")


def _install_work_lines(room: "Room") -> list[ComputedLine]:
    """«Ish: eshik o'rnatish» per door and «Ish: deraza o'rnatish» per m² of window and balcony
    opening (2026-12-05), from the openings stored in the room's own geometry.

    A shared door is fitted once, by the room that owns it. A doorway between two rooms is
    stored in the room it was drawn in; the neighbour only borrows it at render time
    (frontend lib/borrowedOpenings, never saved), and a room created through a wall with a
    door gets no copy of its own (lib/sharedOpenings connectingDoorFor). An opening marked
    ``bare`` is such a hole another room draws (a borrowed copy, or the neighbour's duplicate
    of a door already drawn from the other side): nothing to fit here, so it is skipped.
    """
    doors = 0
    window_m2 = 0.0
    for wall in (room.geometry or {}).get("walls", []) or []:
        for el in wall.get("elements", []) or []:
            if not isinstance(el, dict) or el.get("bare"):
                continue
            if el.get("type") == "eshik":
                doors += 1
            elif el.get("type") in _WINDOW_LIKE:
                window_m2 += _to_metres(_float(el.get("width"))) * _to_metres(_float(el.get("height")))
    return [ln for ln in (
        _finish_work_line("Ish: eshik o'rnatish", doors, "dona", "work_door_uzs", "boshqa"),
        _finish_work_line("Ish: deraza o'rnatish", window_m2, "m²", "work_window_m2_uzs", "boshqa", is_approximate=True),
    ) if ln is not None]


# Which shop category an opening takes: a door a door; a window or a balcony door (a glazed
# unit, as _WINDOW_LIKE fits it) a window.
_OPENING_PRODUCT = {"eshik": ("eshik", "Eshik"), "deraza": ("deraza", "Deraza"), "balkon": ("deraza", "Deraza")}


def _door_model_lines(room: "Room", catalog: dict | None) -> list[ComputedLine]:
    lines = []
    for key, qty in door_model_counts(room).items():
        model = (catalog or {}).get(furniture_catalog_key(key))
        if (not model or model.category != "eshik" or not model.is_active
                or model.status != "approved" or not model.glb_key
                or not model.store or not model.store.is_active or model.store.status != "approved"
                or not model.price_uzs or model.price_uzs < 0):
            continue
        price = int(model.price_uzs)
        lines.append(_make_line(
            label=f"Eshik: {model.name_uz}",
            formula=f"{qty} dona × {price:,} so'm".replace(",", " "),
            qty=qty, unit="dona", price_uzs=price, category="eshik_deraza",
            is_approximate=getattr(model, "price_estimated", False) is True,
            warning="Eshik narxi taxminiy." if getattr(model, "price_estimated", False) is True else None,
            **_source(model),
        ))
    return lines


def _opening_product_lines(room: "Room", materials_map: "dict[str, Material] | None") -> list[ComputedLine]:
    """«Eshik: <name>» / «Deraza: <name>»: the shop door or window picked for each opening
    (2026-12-14), by the piece at the shop's price, one line per product counting the openings
    that picked it. An opening with no pick, a product not loaded (not approved), of the wrong
    category or not sold by the piece adds nothing: no stand-in price is guessed for a door."""
    picked: dict[str, tuple["Material", str, int]] = {}
    for el in _openings(room):
        if el.get("bare"):
            continue
        want = _OPENING_PRODUCT.get(str(el.get("type")))
        key = _uuid_text(el.get("shop_material_id"))
        material = (materials_map or {}).get(key) if key and want else None
        if material is None or str(getattr(material, "category", "")) != want[0] or str(material.unit) != "dona":
            continue
        _, label, n = picked.get(key, (material, want[1], 0))
        picked[key] = (material, label, n + 1)
    return [
        _make_line(
            label=f"{label}: {material.name_uz}",
            formula=f"{n} dona × {int(material.price_uzs):,} so'm".replace(",", " "),
            qty=n, unit="dona", price_uzs=int(material.price_uzs), category="eshik_deraza",
            **_shop(material),
        )
        for material, label, n in picked.values()
    ]


def _tile_lines(
    room: "Room",
    material: "Material",
    norms_map: "dict[str, Norm]",
    plinth_material: "Material | None" = None,
) -> list[ComputedLine]:
    """Plitka (floor tile) + plinth — a tiled room's walls meet the floor
    same as a laminate one's; it used to get no skirting board line at all."""
    floor_area = _floor_covering_area_m2(room)
    # 2-decimal precision with tiyin math
    m2_tiyin = math.ceil(floor_area * TILE_WASTE * 100)   # 2-decimal fixed-point
    m2_needed = m2_tiyin / 100.0
    if _pack_of(material, "m2"):
        # Sold in whole boxes of a stated m² (review #22): rounded up to full boxes.
        qty, unit, price, boxes = _tile_boxes(m2_needed, material, int(material.price_uzs))
        tile_line = _make_line(
            label=f"Plitka: {material.name_uz}",
            formula=f"{floor_area:.2f} m² × {TILE_WASTE:.2f} (chiqindi) = {m2_needed:.2f} m²{boxes}",
            qty=qty, unit=unit, price_uzs=price, category="plitka",
            material_id=str(material.id), **_source(material),
        )
        return [tile_line, *_skirting_lines(room, norms_map, plinth_material, tile_floor=True)]

    # Integer tiyin arithmetic for money
    price_tiyin = int(material.price_uzs) * 100
    subtotal_tiyin = m2_tiyin * int(material.price_uzs)
    subtotal_uzs = subtotal_tiyin // 100

    tile_line = ComputedLine(
        label=f"Plitka: {material.name_uz}",
        formula=(
            f"{floor_area:.2f} m² × {TILE_WASTE:.2f} (chiqindi) "
            f"= {m2_needed:.2f} m²"
        ),
        qty=m2_needed,
        unit="m²",
        unit_price_uzs=int(material.price_uzs),
        subtotal_uzs=subtotal_uzs,
        category="plitka",
        material_id=str(material.id),
        **_source(material),
    )
    return [tile_line, *_skirting_lines(room, norms_map, plinth_material, tile_floor=True)]
