"""Wall and floor tile, backsplash and waterproofing lines (spec 2026-11-10).

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import math
import re
import uuid
from dataclasses import dataclass
from typing import TYPE_CHECKING

from app.services.owned_items import owned_status
from app.services.smeta.constants import (
    EXTRAS_NORM_NOTE,
    FINISH_STAND_IN_NOTE,
    TILE_NORM_NOTE,
    TILE_WASTE,
    WALL_TILE_NORM_NOTE,
)
from app.services.smeta.models import ComputedLine
from app.services.smeta.helpers import (
    _design_state,
    _door_widths_m,
    _float,
    _floor_covering_area_m2,
    _is_bathroom,
    _make_line,
    _pack_of,
    _plumbing_geometry,
    _price_per,
    _qty_text,
    _round2,
    _shop,
    _SOLD_BY_PACK_UNITS,
    _tile_boxes,
    _to_metres,
)
from app.services.smeta.tile_areas import _is_tile, _tile_band_m, _tiled_walls
from app.services.smeta.furniture import _fixture_role, furniture_catalog_key
from app.services.smeta.wall_prep import _bag_from_shop, _consumption

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.room import Room


_WALL_TILE_URL_SIZE = re.compile(r"-(\d+)x(\d+)\.\w+$")


def _covering_tile_size(covering: object) -> tuple[int, int] | None:
    """The size of a wall's tile (mm, short side first), off the studio's baked tile image
    ("/wall/tile/marble-white-600x300.jpg", see frontend wallTileUrl); None when it gives none."""
    url = covering.get("url") if isinstance(covering, dict) else None
    m = _WALL_TILE_URL_SIZE.search(str(url or ""))
    if m is None:
        return None
    a, b = int(m[1]), int(m[2])
    return (min(a, b), max(a, b))


def _floor_tile_size(room: "Room") -> tuple[int, int] | None:
    """The size of a tile floor's tile (mm, short side first), from its laying pattern's plank."""
    pattern = _design_state(room).get("floorPattern")
    settings = pattern.get("settings") if isinstance(pattern, dict) else None
    if not isinstance(settings, dict):
        return None
    a, b = _float(settings.get("plankLengthCm")) * 10, _float(settings.get("plankWidthCm")) * 10
    if a <= 0 or b <= 0:
        return None
    return (int(round(min(a, b))), int(round(max(a, b))))


def _surface_key(catalog: dict, key: str, surface: str | None):
    """catalog[key + "@surface"]. A catalogue built with surface groups (any "@" tile key) never
    falls back to the plain key, which also holds tiles for the other surface: a wall-only tile
    must not price or name a floor (review 2026-12-12). A catalogue without them (an older one)
    keeps the plain key."""
    if surface is None:
        return catalog.get(key)
    if any(k.startswith("finish:plitka") and "@" in k for k in catalog):
        return catalog.get(f"{key}@{surface}")
    return catalog.get(key)


def _tile_stand_in(catalog: dict, sizes: list, surface: str | None = None) -> tuple["Material | None", bool]:
    """The shop tile a tile nobody picked a product for is priced from, and whether the line may
    name it (2026-11-18): the median shop tile of the one size chosen, when there is one, else the
    median of all the shop's tiles, which is no product the user chose and is not named."""
    from app.services.estimate_catalog import tile_size_key

    if sizes and len(set(sizes)) == 1 and sizes[0] is not None:
        shop = _surface_key(catalog, tile_size_key(sizes[0]), surface)
        if _price_per(shop, "m2"):
            return shop, True
    return _surface_key(catalog, "finish:plitka", surface), False


def _wall_tile_line(area_m2: float, wall_ids: list[str], catalog: dict, sizes: list | None = None) -> ComputedLine:
    """The wall tile to buy: the tiled area plus waste, at the shop's median tile price of the
    walls' tile size (nobody picks a tile product for a wall yet), else of every tile, else a norm
    price. Approximate either way; only a tile of the chosen size is named."""
    from app.services.tile_work import load_tile_norms

    shop, named = _tile_stand_in(catalog, sizes or [], "devor")
    shop_price = _price_per(shop, "m2")
    price = shop_price or int(load_tile_norms()["wall_tile_m2_uzs"])
    need = _round2(area_m2 * TILE_WASTE)
    qty, unit, price, boxes = _tile_boxes(need, shop if shop_price and named else None, price)
    walls = f" (devor {', '.join(wall_ids)})" if wall_ids else ""
    label = "Devor plitkasi"
    if shop_price:
        label = f"Devor plitkasi: {shop.name_uz}" if named else "Devor plitkasi (o'rtacha narx)"
    return _make_line(
        label=label,
        formula=f"{area_m2:.2f} m² × {TILE_WASTE:.2f} (chiqindi) = {need:.2f} m²{boxes}{walls}",
        qty=qty, unit=unit, price_uzs=price, category="plitka_devor",
        is_approximate=True,
        warning=FINISH_STAND_IN_NOTE if shop_price else WALL_TILE_NORM_NOTE,
        **(_shop(shop) if shop_price and named else {}),
    )


def wall_tile_product_ids(room: "Room") -> list[str]:
    """The shop tile products picked for the room's tiled walls (the covering's
    ``shopMaterialId``, set by the studio's «Do'kondan tanlang», 2026-12-13): the routers load
    these with the surfaces' products, so the estimate can price the tile the user chose."""
    out: list[str] = []
    for covering in (_design_state(room).get("wallCoverings") or {}).values():
        mid = covering.get("shopMaterialId") if _is_tile(covering) else None
        try:
            key = str(uuid.UUID(str(mid))) if mid else None
        except ValueError:
            key = None  # not an id the studio writes; the wall is priced at the median
        if key and key not in out:
            out.append(key)
    return out


def _uuid_text(raw: object) -> str | None:
    try:
        return str(uuid.UUID(str(raw))) if raw else None
    except ValueError:
        return None


def _openings(room: "Room"):
    """Every opening of the room's own geometry, as stored (borrowed ``bare`` ones included)."""
    for wall in (getattr(room, "geometry", None) or {}).get("walls", []) or []:
        for el in wall.get("elements", []) or []:
            if isinstance(el, dict):
                yield el


def door_model_counts(room: "Room") -> dict[str, int]:
    """A shop GLB represents one leaf. Shared openings are billed by their owner."""
    counts: dict[str, int] = {}
    for el in _openings(room):
        if el.get("type") != "eshik" or el.get("bare") or el.get("shop_material_id"):
            continue
        kind = el.get("door_kind")
        style = el.get("style_id")
        if kind == "opening" or not isinstance(style, str) or not style.startswith("glb:"):
            continue
        key = _uuid_text(style[4:])
        if key:
            leaves = 2 if kind in ("double_hinged", "double_sliding") else 1
            counts[key] = counts.get(key, 0) + leaves
    return counts


def opening_product_ids(room: "Room") -> list[str]:
    """The shop doors and windows picked for the room's openings (the element's
    ``shop_material_id``, set by the studio's «Do'kondan tanlang», 2026-12-14)."""
    out: list[str] = []
    for el in _openings(room):
        key = None if el.get("bare") else _uuid_text(el.get("shop_material_id"))
        if key and key not in out:
            out.append(key)
    return out


def picked_product_ids(room: "Room") -> list[str]:
    """Every shop product the user picked in the studio outside ``surfaces``: tiles for tiled
    walls and doors and windows for openings. The routers load these with the surfaces' products."""
    out = wall_tile_product_ids(room)
    return out + [k for k in opening_product_ids(room) if k not in out]


def _wall_tile_product(covering: dict, materials_map: "dict[str, Material] | None") -> "Material | None":
    """The shop tile picked for a tiled wall, when it is loaded and sold by the square metre."""
    mid = covering.get("shopMaterialId")
    material = (materials_map or {}).get(str(mid)) if mid else None
    if material is None or str(getattr(material, "category", "")) != "plitka":
        return None
    return material if _price_per(material, "m2") else None


def _wall_tile_lines(
    room: "Room", tiled: list[tuple[str, float]], catalog: dict, materials_map: "dict[str, Material] | None",
) -> list[ComputedLine]:
    """The wall tile to buy: a line per shop tile the user picked for its walls, at that product's
    own price, and the rest of the tiled walls at the shops' median (``_wall_tile_line``). Before,
    a picked tile was priced at the median too (2026-12-13)."""
    coverings = {key: covering for key, _, covering, _ in _tiled_walls(room)}
    by_product: dict[str, tuple["Material", list[tuple[str, float]]]] = {}
    rest: list[tuple[str, float]] = []
    for wall, area in tiled:
        if area <= 0:
            continue
        material = _wall_tile_product(coverings.get(wall) or {}, materials_map)
        if material is None:
            rest.append((wall, area))
        else:
            by_product.setdefault(str(material.id), (material, []))[1].append((wall, area))
    lines: list[ComputedLine] = []
    for material, walls in by_product.values():
        area_m2 = sum(a for _, a in walls)
        need = _round2(area_m2 * TILE_WASTE)
        qty, unit, price, boxes = _tile_boxes(need, material, int(_price_per(material, "m2") or 0))
        lines.append(_make_line(
            label=f"Devor plitkasi: {material.name_uz}",
            formula=f"{area_m2:.2f} m² × {TILE_WASTE:.2f} (chiqindi) = {need:.2f} m²{boxes} (devor {', '.join(w for w, _ in walls)})",
            qty=qty, unit=unit, price_uzs=price, category="plitka_devor",
            **_shop(material),
        ))
    if rest:
        lines.append(_wall_tile_line(
            sum(a for _, a in rest), [w for w, _ in rest], catalog,
            [_covering_tile_size(coverings.get(w)) for w, _ in rest],
        ))
    return lines


def _floor_tile_area_m2(room: "Room", floor_mat: "Material | None", floor_already_done: bool) -> float:
    """The floor area laid in tile now: a picked tile product, or the studio's tile floor with no
    product behind it. Nothing for a floor already finished."""
    if floor_already_done:
        return 0.0
    if floor_mat is not None:
        is_tile = str(getattr(floor_mat, "category", "")) == "plitka"
    else:
        ds = _design_state(room)
        is_tile = ds.get("floorConfigured") is True and ds.get("floorType") == "tile"
    return _floor_covering_area_m2(room) if is_tile else 0.0


def _packed_line(*, label: str, area_m2: float, kg_m2: float, norm_pack_kg: float, norm_pack_uzs: int,
                 unit: str, shop: "Material | None") -> ComputedLine:
    """A material bought in whole packs for an area: the shop's tagged product in its own pack, else
    the norm pack at the norm price, marked approximate."""
    bag = _bag_from_shop(shop)
    if bag:
        kg_m2 = _consumption(shop) or kg_m2
    kg = area_m2 * kg_m2
    pack_kg, price = bag if bag else (norm_pack_kg, norm_pack_uzs)
    packs = max(1, math.ceil(kg / pack_kg - 1e-9))
    return _make_line(
        label=f"{label}: {shop.name_uz}" if bag else label,
        formula=f"{area_m2:.2f} m² × {kg_m2:g} kg/m² = {kg:.1f} kg → {packs} {unit} ({pack_kg:g} kg)",
        qty=packs, unit=unit, price_uzs=int(price), category="plitka_ish",
        is_approximate=not bag, warning=None if bag else TILE_NORM_NOTE,
        **(_shop(shop) if bag else {}),
    )


def _tile_work_lines(floor_m2: float, wall_m2: float, catalog: dict, backsplash_m2: float = 0.0) -> list[ComputedLine]:
    """What laying tile takes besides the tile: adhesive and grout for the whole tiled area (a tile
    backsplash's too, spec 2026-11-14), and the tiler's work, the floor and the walls at their own
    rates (spec 2026-11-10); a backsplash's laying is its own line (``_backsplash_lines``)."""
    from app.services.tile_work import load_tile_norms

    area = floor_m2 + wall_m2 + backsplash_m2
    if area <= 0:
        return []
    n = load_tile_norms()
    lines = [
        _packed_line(label="Plitka yelimi", area_m2=area, kg_m2=n["adhesive_kg_m2"], norm_pack_kg=n["adhesive_bag_kg"],
                     norm_pack_uzs=n["adhesive_bag_uzs"], unit="qop", shop=catalog.get("plitka_yelimi")),
        _packed_line(label="Zatirka", area_m2=area, kg_m2=n["grout_kg_m2"], norm_pack_kg=n["grout_pack_kg"],
                     norm_pack_uzs=n["grout_pack_uzs"], unit="dona", shop=catalog.get("zatirka")),
    ]
    for label, m2, price in (
        ("Ish: pol plitkasini terish", floor_m2, n["work_floor_m2_uzs"]),
        ("Ish: devor plitkasini terish", wall_m2, n["work_wall_m2_uzs"]),
    ):
        if m2 > 0:
            qty = _round2(m2)
            lines.append(_make_line(
                label=label, formula=f"{_qty_text(qty)} m² × {int(price):,} so'm".replace(",", " "),
                qty=qty, unit="m²", price_uzs=int(price), category="plitka_ish",
            ))
    return lines


def _backsplash_lines(room: "Room", catalog: dict) -> tuple[list[ComputedLine], float, dict[str, float]]:
    """A kitchen backsplash (spec 2026-11-14), in any room that has one: the tile ones' tile (plus
    waste) and laying, the skinali ones' glass and fitting, by the square metre of what is left of
    each once the doors and windows are cut out. Also the tile backsplashes' area (for the adhesive
    and grout) and, per wall, the part of each backsplash inside that wall's tile band (not tiled twice)."""
    from app.services.backsplash import backsplash_area_m2, backsplash_pieces, studio_walls, valid_backsplashes
    from app.services.tile_work import load_tile_norms

    saved = valid_backsplashes(_design_state(room).get("backsplashes"))
    if not saved:
        return [], 0.0, {}
    walls = studio_walls(room)
    ceiling_h_m = _to_metres(_float(room.ceiling_h, 2.7))
    ceiling_mm = ceiling_h_m * 1000
    bands = {key: _tile_band_m(covering, ceiling_h_m) * 1000 for key, _, covering, _ in _tiled_walls(room)}
    by_material: dict[str, list[tuple[float, list]]] = {"tile": [], "skinali": []}
    cover: dict[str, float] = {}
    for b in saved:
        pieces = backsplash_pieces(b, walls, ceiling_mm)
        area = backsplash_area_m2(pieces)
        if area <= 0:
            continue
        by_material[b["material"]].append((area, pieces))
        band = bands.get(b["wallId"])
        if band:
            cover[b["wallId"]] = cover.get(b["wallId"], 0.0) + sum(
                (x1 - x0) * max(0.0, min(y1, band) - y0) for x0, x1, y0, y1 in pieces) / 1e6

    def expr(items: list[tuple[float, list]]) -> tuple[float, str]:
        total = sum(a for a, _ in items)
        if len(items) == 1 and len(items[0][1]) == 1:
            x0, x1, y0, y1 = items[0][1][0]
            return total, f"{(x1 - x0) / 1000:.2f} m × {(y1 - y0) / 1000:.2f} m = {total:.2f} m²"
        if len(items) == 1:
            return total, f"{total:.2f} m²"
        return total, " + ".join(f"{a:.2f}" for a, _ in items) + f" = {total:.2f} m²"

    n = load_tile_norms()
    fmt = lambda v: f"{int(v):,}".replace(",", " ")  # noqa: E731
    lines: list[ComputedLine] = []
    tile_m2 = 0.0
    if by_material["tile"]:
        tile_m2, text = expr(by_material["tile"])
        shop = _surface_key(catalog, "finish:plitka", "devor")
        shop_price = _price_per(shop, "m2")
        qty = _round2(tile_m2 * TILE_WASTE)
        lines.append(_make_line(
            label="Fartuk plitkasi (o'rtacha narx)" if shop_price else "Fartuk plitkasi",
            formula=f"{text} × {TILE_WASTE:.2f} (chiqindi) = {qty:.2f} m²", qty=qty, unit="m²",
            price_uzs=shop_price or int(n["wall_tile_m2_uzs"]), category="fartuk", is_approximate=True,
            warning=FINISH_STAND_IN_NOTE if shop_price else WALL_TILE_NORM_NOTE,
        ))
        work = int(n["work_backsplash_m2_uzs"])
        lines.append(_make_line(
            label="Ish: fartuk plitkasini terish", formula=f"{_round2(tile_m2):.2f} m² × {fmt(work)} so'm",
            qty=_round2(tile_m2), unit="m²", price_uzs=work, category="fartuk",
        ))
    if by_material["skinali"]:
        glass_m2, text = expr(by_material["skinali"])
        shop = catalog.get("skinali")
        shop_price = _price_per(shop, "m2")
        qty = _round2(glass_m2)
        lines.append(_make_line(
            label=f"Skinali (shisha fartuk): {shop.name_uz}" if shop_price else "Skinali (shisha fartuk)",
            formula=text, qty=qty, unit="m²", price_uzs=shop_price or int(n["skinali_m2_uzs"]), category="fartuk",
            is_approximate=not shop_price, warning=None if shop_price else EXTRAS_NORM_NOTE, **(_shop(shop) if shop_price else {}),
        ))
        work = int(n["work_skinali_m2_uzs"])
        lines.append(_make_line(
            label="Ish: skinali o'rnatish", formula=f"{_qty_text(qty)} m² × {fmt(work)} so'm",
            qty=qty, unit="m²", price_uzs=work, category="fartuk",
        ))
    return lines, tile_m2, cover


# A usual bathtub and shower tray, cm (width, depth): what a catalog row with no footprint is read as.
_WET_FOOTPRINT_CM = {"bathtub": (170, 70), "shower": (90, 90)}


# An owned piece the user replaced or removed is physically gone: it takes no floor and no waterproofing.
_GONE = ("replaced", "removed")


def _wet_fixtures(room: "Room", catalog: dict) -> list[dict]:
    """The placed bathtubs and showers, as app.services.waterproofing takes them: where each
    stands and its footprint (the shop row's, a usual one of its kind when it has none)."""
    out = []
    for item in (room.state or {}).get("furniture") or []:
        fid = item.get("furniture_id") if isinstance(item, dict) and owned_status(item) not in _GONE else None
        if not fid:
            continue
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        role = _fixture_role(fid, row, {fid: str(item["name"])} if item.get("name") else {})
        if role not in _WET_FOOTPRINT_CM:
            continue
        k = _float(item.get("scaleOverride")) or 1
        w_cm, d_cm = _WET_FOOTPRINT_CM[role]
        out.append({
            "x": item.get("x"), "y": item.get("y"), "rotation": item.get("rotation"),
            "w": (_float(getattr(row, "footprint_w", None)) or w_cm) / 100 * k,
            "d": (_float(getattr(row, "footprint_d", None)) or d_cm) / 100 * k,
        })
    return out


def _waterproofing_lines(room: "Room", catalog: "dict | None" = None, floor_already_done: bool = False) -> list[ComputedLine]:
    """A bathroom's waterproofing (spec 2026-11-10): mastic and tape for the floor, the foot of the
    walls and the walls round the bathtub and shower, and the work. Nothing for any other room, and
    nothing once the floor is finished: the seal lies under the floor finish and was laid before it."""
    if floor_already_done or not _is_bathroom(room):
        return []
    from app.services.tile_work import load_tile_norms
    from app.services.waterproofing import waterproof_areas

    catalog = catalog or {}
    n = load_tile_norms()
    a = waterproof_areas(_plumbing_geometry(room), _wet_fixtures(room, catalog), _floor_covering_area_m2(room), _door_widths_m(room))
    if a["total"] <= 0:
        return []
    mastic = catalog.get("gidro_mastika")
    bag = _bag_from_shop(mastic)
    kg_m2 = (_consumption(mastic) if bag else None) or float(n["mastic_kg_m2"])
    kg = a["total"] * kg_m2
    working = (
        f"Pol {a['floor']:.2f} m² + devor tagi {a['base']:.2f} m² + ho'l zona {a['wet']:.2f} m² "
        f"= {a['total']:.2f} m² × {kg_m2:g} kg/m² = {kg:.1f} kg"
    )
    per_kg = None if bag else _price_per(mastic, "kg")
    if bag:
        packs = max(1, math.ceil(kg / bag[0] - 1e-9))
        mastic_line = _make_line(
            label=f"Gidroizolyatsiya mastikasi: {mastic.name_uz}", formula=f"{working} → {packs} dona ({bag[0]:g} kg)",
            qty=packs, unit="dona", price_uzs=bag[1], category="plitka_ish", **_shop(mastic),
        )
    else:
        mastic_line = _make_line(
            label=f"Gidroizolyatsiya mastikasi: {mastic.name_uz}" if per_kg else "Gidroizolyatsiya mastikasi",
            formula=working, qty=math.ceil(kg - 1e-9), unit="kg",
            price_uzs=per_kg or int(n["mastic_kg_uzs"]), category="plitka_ish",
            is_approximate=not per_kg, warning=None if per_kg else TILE_NORM_NOTE,
            **(_shop(mastic) if per_kg else {}),
        )
    tape = catalog.get("gidro_lenta")
    roll_m = _pack_of(tape, "m") if str(getattr(tape, "unit", "")) in _SOLD_BY_PACK_UNITS else None
    tape_price = _price_per(tape, "m")
    metres = math.ceil(a["tape_m"] - 1e-9)
    if roll_m:
        # A roll is bought whole, not by the metre.
        rolls = max(1, math.ceil(a["tape_m"] / roll_m - 1e-9))
        tape_line = _make_line(
            label=f"Gidroizolyatsiya lentasi: {tape.name_uz}", formula=f"{a['tape_m']:.2f} m ÷ {roll_m:g} m → {rolls} rulon",
            qty=rolls, unit="rulon", price_uzs=int(tape.price_uzs), category="plitka_ish", **_shop(tape),
        )
    else:
        tape_line = _make_line(
            label=f"Gidroizolyatsiya lentasi: {tape.name_uz}" if tape_price else "Gidroizolyatsiya lentasi",
            formula=f"{a['tape_m']:.2f} m → {metres} m", qty=metres, unit="m",
            price_uzs=tape_price or int(n["tape_m_uzs"]), category="plitka_ish",
            is_approximate=not tape_price, warning=None if tape_price else TILE_NORM_NOTE,
            **(_shop(tape) if tape_price else {}),
        )
    work_price = int(n["work_waterproof_m2_uzs"])
    work_line = _make_line(
        label="Ish: gidroizolyatsiya", formula=f"{a['total']:.2f} m² × {work_price:,} so'm".replace(",", " "),
        qty=a["total"], unit="m²", price_uzs=work_price, category="plitka_ish",
    )
    return [mastic_line, tape_line, work_line]


@dataclass
class WallpaperRoll:
    """A shop's wallpaper from the studio library (a Wallpaper row) that the estimate can
    price by the roll: it has a roll width, a roll length and a price per roll. Built by
    app.services.estimate_catalog and handed in through ``catalog``."""

    name: str
    price_uzs: int
    roll_width_cm: float
    roll_length_m: float
    store_name: str | None = None
    store_id: str | None = None
    image_url: str | None = None
