"""Pure deterministic smeta (estimate) calculation engine.

All monetary arithmetic is done in tiyin (UZS × 100) to avoid floating-point
rounding errors.  The public surface is a single function:

    compute_estimate(room, materials_map, norms_map) -> ComputedEstimate

No database access, no I/O — call it from within a router after loading the
required ORM objects.

Delta mechanic
---------------
``compute_estimate`` accepts optional ``current_state`` / ``floor_state`` /
``ceiling_state`` parameters (construction-progress stage, see
``STAGE_ORDER`` below). Every caller is expected to pass the room's real
``RoomState`` (routers load it and default to "xom" when the room has none
yet — see ``app.routers.estimate`` and ``app.routers.room_state``).  When
omitted (``None``), ``stage_index()`` treats it as "xom" (raw shell) — the
safest default, since it includes every prep line rather than silently
skipping one.

Prep lines whose stage is already behind the room's current progress are
skipped — this is the core of the "delta" mechanic implemented in
``app.services.delta``.  The paint/wallpaper finish line itself is never
skipped: choosing a finish is the whole point of the tool, independent of
how far the room's substrate prep has progressed.
"""
from __future__ import annotations

import math
import re
import uuid
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from app.services.owned_items import explicit_finish_picked, is_owned, owned_status, scan_reviewed

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.norm import Norm
    from app.models.room import Room

from app.services.smeta.catalog_prices import (  # noqa: F401
    DEFAULT_LIGHT_TYPE,
    FURNITURE_CATALOG_PRICES_UZS,
    FURNITURE_FALLBACK_BY_NAME,
    FURNITURE_FALLBACK_BY_ROLE,
    furniture_fallback_price,
    FURNITURE_FALLBACK_PRICE_UZS,
    _furniture_role,
    LIGHT_CATALOG_PRICES_UZS,
    LIGHT_FALLBACK_PRICE_UZS,
    LIGHT_TYPE_NAMES,
)
from app.services.smeta.constants import (  # noqa: F401
    APPROXIMATE_NORM_NOTE,
    BUILDING_PICKABLE_KEYS,
    DOOR_WIDTH_DEFAULT_M,
    DRYWALL_SHEET_M2,
    DRYWALL_SHEET_PRICE_UZS,
    DRYWALL_WASTE,
    ELEC_AVG_RUN_M,
    ELEC_CABLE_PRICE_UZS,
    ELEC_SLACK,
    ELECTRICAL_PICKABLE_KEYS,
    EXTRAS_NORM_NOTE,
    FAN_CABLE_NOTE,
    FINISH_STAND_IN_NOTE,
    FULL_DROP_CEILING_DESIGNS,
    GALTEL_PIECE_M,
    GALTEL_PIECE_PRICE_UZS,
    _is_wall_surface_key,
    LAMINAT_WASTE_DEFAULT,
    LED_STRIP_PRICE_PER_M_UZS,
    NON_WALL_SURFACE_KEYS,
    PACK_M2,
    PAINT_FALLBACK_PRICE_PER_LITER_UZS,
    _PER_PACK_UNITS,
    PICKABLE_SMETA_KEYS,
    PICKED_PRODUCT_PREFIX,
    _picked_products,
    PLASTER_BAG_KG,
    PLASTER_BAG_PRICE_UZS,
    PLASTER_NORM_LAYER_MM,
    PLASTER_RATE_KG_M2,
    PLINTH_PIECE_M,
    PLINTH_PIECE_PRICE_UZS,
    PLUMBING_PICKABLE_KEYS,
    PRIMER_BAG_KG,
    PRIMER_BAG_PRICE_UZS,
    PRIMER_RATE_KG_M2,
    PROFILE_PRICE_PER_M_UZS,
    PUTTY_BAG_KG,
    PUTTY_BAG_PRICE_UZS,
    PUTTY_RATE_KG_M2,
    RING_ONLY_CEILING_DESIGNS,
    ROLL_AREA_M2,
    ROLL_LENGTH_M,
    ROLL_WIDTH_M,
    stage_index,
    STAGE_ORDER,
    STAGE_SHPAKLOVKA,
    STAGE_SUVOQ,
    TILE_NORM_NOTE,
    TILE_WASTE,
    WALL_TILE_NORM_NOTE,
    WASTE_FACTORS,
)
from app.services.smeta.models import (  # noqa: F401
    ComputedEstimate,
    ComputedLine,
)
from app.services.smeta.helpers import (  # noqa: F401
    _design_state,
    _door_widths_m,
    _finish_work_line,
    _float,
    _floor_covering_area_m2,
    _is_bathroom,
    _is_kitchen,
    load_finish_work_norms,
    _make_line,
    _named,
    _OPENING_GAP_MM,
    _pack_of,
    _plumbing_geometry,
    _price_per,
    _qty_text,
    _resolve_element_positions,
    _riser_footprint_m2,
    _round2,
    _shop,
    _SOLD_BY_PACK_UNITS,
    _source,
    _store_name,
    _to_metres,
)
from app.services.smeta.tile_areas import (  # noqa: F401
    _band_opening_m2,
    _is_tile,
    _opening_span_m,
    _tile_above_areas,
    _tile_band_m,
    TILE_BAND_MIN_M,
    _tile_wall_areas,
    _tiled_walls,
)
from app.services.smeta.furniture import (  # noqa: F401
    ASSEMBLED_FURNITURE_ROLES,
    _assembly_work_lines,
    _BATH_OWN_GLASS,
    FIXTURE_PART_LABELS,
    FIXTURE_PART_WORDS,
    FIXTURE_PARTS,
    _fixture_role,
    FIXTURE_WORK_NAMES,
    furniture_catalog_key,
    _furniture_lines,
    _kitchen_set_line,
    _OWN_GLASS,
    _OWN_MIXER,
    PIPE_LABELS,
    PLUMBING_NORM_WARNING,
    PLUMBING_RESERVE,
    PLUMBING_ROLES,
    _WALL_HUNG,
    _work_names,
)
from app.services.smeta.wall_prep import (  # noqa: F401
    _backsplash_over_paint,
    _bag_from_shop,
    _consumption,
    _grunt_line,
    _painted_wall_areas,
    _plaster_line,
    plaster_thickness_mm,
    _primer_from_shop,
    _putty_line,
    _texture_wall_areas,
    _wallpaper_wall_m2,
)
from app.services.smeta.extra_works import (  # noqa: F401
    _extra_work_lines,
    _FLOOR_STRIP,
    _screed_mix_line,
    SCREED_MM_MAX,
    SCREED_MM_MIN,
    screed_thickness_mm,
    _strip_band_m,
    _WALL_STRIP,
    _wall_strip_areas,
)
from app.services.smeta.tiles import (  # noqa: F401
    _backsplash_lines,
    _covering_tile_size,
    _floor_tile_area_m2,
    _floor_tile_size,
    _GONE,
    opening_product_ids,
    _openings,
    _packed_line,
    picked_product_ids,
    _surface_key,
    _tile_stand_in,
    _tile_work_lines,
    _uuid_text,
    _wall_tile_line,
    _wall_tile_lines,
    _wall_tile_product,
    wall_tile_product_ids,
    _WALL_TILE_URL_SIZE,
    WallpaperRoll,
    _waterproofing_lines,
    _wet_fixtures,
    _WET_FOOTPRINT_CM,
)
from app.services.smeta.finishes import (  # noqa: F401
    _laminate_lines,
    _PAINT_CAN,
    paint_can,
    _paint_can_l,
    _paint_litres,
    _paint_only_line,
    _PaintMaterialLike,
    _plinth_line,
    _shop_wallpaper,
    _shop_wallpaper_lines,
    _skirting_lines,
    _texture_line,
    wallpaper_catalog_key,
    _wallpaper_lines,
)
from app.services.smeta.floors import (  # noqa: F401
    BOARD_FLOOR_KEY,
    _designed_floor_lines,
    _DESIGNED_FLOORS,
    _galtel_line,
    _galtel_work_line,
    _install_work_lines,
    _norm_floor_tile_line,
    _OPENING_PRODUCT,
    _opening_product_lines,
    PARQUET_AVG_LABEL,
    _tile_lines,
    _WINDOW_LIKE,
)
from app.services.smeta.plumbing_parts import (  # noqa: F401
    _chase_lines,
    _collector_lines,
    _demolition_lines,
    _electric_rail_lines,
    _fixed_footprint_m2,
    _FIXED_ON_FLOOR,
    _fixture_part_lines,
    _frame_box_lines,
    _heated_floor_lines,
    _owned_fixture_removal_lines,
    _owned_plumbing_removals,
    _owned_work_lines,
    _part_kind,
    _piece_line,
    plumbing_prices,
    _rail_lines,
    _safety_lines,
    _screen_lines,
    _shower_slope_lines,
    _shower_zones,
    _SOCKET_LABELS,
    _washer_socket_lines,
    _water_heater_lines,
    _water_inlet_lines,
    WATER_INLET_PARTS,
)


PLUMBING_FITTINGS_WARNING = "Narx taxminiy — fitinglar uchun o'rtacha narx olindi."


def _saved_riser(state: dict, geometry: dict) -> tuple[str, float] | None:
    """The riser the studio saved with the room (``plumbingRiser``: it knows which corner is nearest
    the door), when it is on a wall the room still has."""
    saved = state.get("plumbingRiser")
    if not isinstance(saved, dict):
        return None
    ids = {str(w.get("id")) for w in geometry.get("walls") or [] if isinstance(w, dict)}
    if str(saved.get("wallId")) not in ids:
        return None
    return (str(saved["wallId"]), _float(saved.get("positionMm")))


def _derived_points(room: "Room", catalog: dict, names: dict[str, str]) -> list[dict]:
    """A room saved before plumbing existed (no ``plumbing`` key): its fixtures' points, worked out
    as the studio works them out (app.services.plumbing.fixture_points), so its estimate has the
    pipes without the room being opened first. The studio saves the same points when it is opened."""
    from app.services.plumbing import fixture_points

    geometry = _plumbing_geometry(room)
    out: list[dict] = []
    for item in (room.state or {}).get("furniture") or []:
        fid = item.get("furniture_id") if isinstance(item, dict) and not is_owned(item) else None
        if not fid:
            continue
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        role = _fixture_role(fid, row, {**names, **({fid: str(item["name"])} if item.get("name") else {})})
        if role is None:
            continue
        depth = (_float(getattr(row, "footprint_d", None)) or 60) / 100 * (_float(item.get("scaleOverride")) or 1)
        out.extend(fixture_points(item, role, depth, geometry))
    return out


# The fittings counted from the pipe scheme, in the order they are listed (spec 2026-11-11).
PLUMBING_FITTING_LABELS = {
    "tee_20": "PPR troynik Ø20",
    "elbow_20": "PPR burchak Ø20",
    "outlet_20": "Suv rozetkasi Ø20",
    "valve_20": "Sharli kran Ø20",
    "tee_50": "Kanalizatsiya troynigi Ø50",
    "elbow_50": "Kanalizatsiya burchagi Ø50",
    "tee_110_50": "Kanalizatsiya troynigi Ø110/50",
    "elbow_110": "Kanalizatsiya burchagi Ø110",
}


def _fitting_formula(key: str, why: dict, count: int) -> str:
    """Where a fitting's count comes from, in the words smeta_text translates: only the parts that are
    not zero, and "= n dona" when there are two (review minors 2 and 3)."""
    def terms(*parts: tuple[int, str]) -> str:
        shown = [f"{n} {word}" for n, word in parts if n]
        return " + ".join(shown) + (f" = {count} dona" if len(shown) > 1 else "")

    if key == "tee_20":
        return terms((why["branches"], "tarmoq"), (why["riser"], "stoyak"))
    if key in ("elbow_20", "elbow_50"):
        return terms((why["corners"], "xona burchagi"), (why["ends"], "magistral uchi"))
    if key == "elbow_110":
        return terms((why["toilets"], "unitaz"), (why["corners"], "xona burchagi"))
    return {
        "outlet_20": f"{why.get('points', 0)} nuqta", "valve_20": f"{why.get('lines', 0)} liniya",
        "tee_50": f"{why.get('branches', 0)} tarmoq", "tee_110_50": f"{why.get('joins', 0)} ulanish",
    }[key]


def _plumbing_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """The "santexnika" section: each fixture placed (priced like furniture), the pipes of the room's
    pipe scheme (spec 2026-11-11: a trunk per pipe kind along the walls and a branch to each point,
    ×1.15 reserve), the fittings counted from that scheme by type, and the plumber's work per point
    and per fixture. A shop pipe product under "pipe:<kind>" prices its line; otherwise the norm
    does, flagged approximate."""
    from app.services.bathroom_extras import load_bathroom_extras_norms
    from app.services.pipe_scheme import pipe_scheme, route_of, sound_point
    from app.services.plumbing import load_plumbing_norms, riser_spot
    from app.services.towel_rail import is_electric, rail_points, valid_rails
    from app.services.washer import is_dishwasher, is_kitchen_sink, valid_washers, washer_points

    catalog = catalog or {}
    state: dict = room.state or {}
    norms = load_plumbing_norms()
    prices = plumbing_prices(catalog, norms)
    lines: list[ComputedLine] = []
    # Heated towel rails hung on the walls (spec 2026-11-10): not furniture, a list of their own.
    geometry = _plumbing_geometry(room)
    rails = valid_rails(state.get("towelRails"), geometry)
    # Heated by water or electric (2026-11-14): an electric one has no water points, and lines of its own.
    electric_rails = [r for r in rails if is_electric(r)]
    rails = [r for r in rails if not is_electric(r)]
    # Washing machines (spec 2026-11-13): a list of their own too; the machine itself is not priced.
    washers = valid_washers(state.get("washers"), geometry)
    # A dishwasher (2026-11-16) is one of them, priced by lines of its own; its points are the same kind.
    dishwashers = [m for m in washers if is_dishwasher(m)]
    # A kitchen sink (kitchen QA 2026-11-18): on a wall like them, priced as a kitchen's sink fixture.
    kitchen_sinks = [m for m in washers if is_kitchen_sink(m)]
    machines = [m for m in washers if not is_dishwasher(m) and not is_kitchen_sink(m)]

    # Fixtures, one line per distinct piece; and how many of each role for the work lines.
    counts: dict[str, int] = {}
    names: dict[str, str] = {}
    snapshots: dict[str, int] = {}
    for item in state.get("furniture") or []:
        fid = item.get("furniture_id") if isinstance(item, dict) and not is_owned(item) else None
        if not fid:
            continue
        counts[fid] = counts.get(fid, 0) + 1
        if item.get("name") and fid not in names:
            names[fid] = str(item["name"])
        snap = item.get("unitPriceUzs")
        if isinstance(snap, (int, float)) and snap > 0 and fid not in snapshots:
            snapshots[fid] = int(snap)
    roles: dict[str, int] = {}
    # The same fixtures by the parts they need (FIXTURE_PARTS).
    part_kinds: dict[str, int] = {}
    # The showers a screen can be put on: not those sold with their own glass.
    screen_showers = 0
    screen_baths = 0
    kitchen = _is_kitchen(room)
    for fid, qty in sorted(counts.items()):
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        role = _fixture_role(fid, row, names)
        if role is None:
            continue
        roles[role] = roles.get(role, 0) + qty
        kind = _part_kind(role, (getattr(row, "name_uz", None) if row is not None else None) or names.get(fid) or fid, kitchen)
        part_kinds[kind] = part_kinds.get(kind, 0) + qty
        if role == "bathtub" and not _BATH_OWN_GLASS.search((getattr(row, "name_uz", None) if row is not None else None) or names.get(fid) or fid):
            screen_baths += qty
        if role == "shower" and not _OWN_GLASS.search((getattr(row, "name_uz", None) if row is not None else None) or names.get(fid) or fid):
            screen_showers += qty
        row_price = getattr(row, "price_uzs", None) if row is not None else None
        price = (int(row_price) if row_price and row_price > 0 else None) or snapshots.get(fid) or FURNITURE_CATALOG_PRICES_UZS.get(fid)
        approx = price is None
        label = (getattr(row, "name_uz", None) if row is not None else None) or names.get(fid) or fid
        price = price or furniture_fallback_price(row, label)
        lines.append(_make_line(
            label=f"Santexnika: {label}",
            formula=f"{qty} dona × {price:,} so'm".replace(",", " "),
            qty=qty, unit="dona", price_uzs=price, category="santexnika",
            **(_source(row) if row is not None else {}),
            is_approximate=approx,
            warning="Narx taxminiy — bu jihoz uchun aniq narx bazada yo'q." if approx else None,
        ))

    if kitchen_sinks:
        # Its mixer, trap and hoses, and the work to fit it; the sink itself is the kitchen set's.
        roles["sink"] = roles.get("sink", 0) + len(kitchen_sinks)
        part_kinds["kitchen_sink"] = part_kinds.get("kitchen_sink", 0) + len(kitchen_sinks)

    floor_drain = _design_state(room).get("floorDrain") is True
    lines.extend(_fixture_part_lines(part_kinds, catalog, norms, floor_drain))
    if machines:
        n = len(machines)
        for key, label in (("kran_kir", "Kir yuvish mashinasi krani"), ("sifon_kir", "Kir yuvish mashinasi sifoni")):
            lines.append(_piece_line(label, catalog.get(key), int(norms["part_uzs"][key]), "santexnika", qty=n, why=f"{n} mashina"))
    if dishwashers:
        n = len(dishwashers)
        for key, label in (("kran_idish", "Idish yuvish mashinasi krani (uchlik bilan)"), ("sifon_idish", "Idish yuvish mashinasi sifoni (chiqishli)")):
            lines.append(_piece_line(label, catalog.get(key), int(norms["part_uzs"][key]), "santexnika", qty=n, why=f"{n} mashina"))

    if rails:
        lines.extend(_rail_lines("Sochiq quritgich", rails, catalog.get("sochiq_quritgich"), load_bathroom_extras_norms()["towel_rail_uzs_by_size"]))

    # Pipes, from the points saved with the room.
    # A fixture's point whose fixture is gone (a design replaced it) belongs to nothing: not priced.
    placed_ids = {item.get("id") for item in state.get("furniture") or [] if isinstance(item, dict) and not is_owned(item)}
    saved_points = state.get("plumbing") if "plumbing" in state else _derived_points(room, catalog, names)
    points = [
        p for p in saved_points or []
        if isinstance(p, dict) and p.get("wallId") and not p.get("railId") and not p.get("washerId")
        and (not p.get("fixtureId") or p.get("fixtureId") in placed_ids)
    ]
    # A rail's two points are never saved: they are worked out from the rail, as the studio does.
    points += rail_points(rails, geometry)
    # So are a washing machine's (lib/washer.ts).
    points += washer_points(washers, geometry)
    if points:
        riser = _saved_riser(state, geometry) or riser_spot(geometry, None)
        # One scheme for the room (spec 2026-11-11): a trunk per pipe kind and a branch to each point.
        collector = _design_state(room).get("waterScheme") == "collector"
        route = route_of(_design_state(room))
        scheme = pipe_scheme(geometry, riser, points, collector, route)
        for kind in ("drain_50", "drain_110", "water_20"):
            pipe = scheme["pipes"][kind]
            mm = pipe["trunkMm"] + pipe["branchMm"]
            if mm <= 0:
                continue
            metres = _round2(mm / 1000 * PLUMBING_RESERVE)
            shop = catalog.get(f"pipe:{kind}")
            shop_price = _price_per(shop, "m")
            price = prices["pipe_m_uzs"][kind]
            lines.append(_make_line(
                label=f"{PIPE_LABELS[kind]}: {shop.name_uz}" if shop_price else PIPE_LABELS[kind],
                formula=(f"Magistral {pipe['trunkMm'] / 1000:.2f} m + tik bo'laklar {pipe['branchMm'] / 1000:.2f} m"
                         f" = {mm / 1000:.2f} m × {PLUMBING_RESERVE} = {metres:.2f} m"),
                qty=metres, unit="m", price_uzs=price, category="santexnika",
                is_approximate=not shop_price,
                warning=None if shop_price else PLUMBING_NORM_WARNING,
                **(_shop(shop) if shop_price else {}),
            ))
        for key, label in PLUMBING_FITTING_LABELS.items():
            count = scheme["fittings"][key]
            if count <= 0:
                continue
            lines.append(_make_line(
                label=label, formula=_fitting_formula(key, scheme["why"][key], count), qty=count, unit="dona",
                price_uzs=prices["fitting_uzs"][key], category="santexnika",
                is_approximate=True, warning=PLUMBING_FITTINGS_WARNING,
            ))
        lines.extend(_collector_lines(scheme["collectors"], catalog, norms))
        if _design_state(room).get("pipesInWall") is not False:
            lines.extend(_chase_lines(scheme["pipes"], norms, route.get("waterTrunk") == "floor"))
        # The plumber connects the points the scheme can read; one with no height or place is not priced.
        n = sum(1 for p in points if sound_point(p))
    if points and n:
        lines.append(_make_line(
            label="Ish: nuqtani ulash",
            formula=f"{n} nuqta × {int(norms['work_point_uzs']):,} so'm".replace(",", " "),
            qty=n, unit="nuqta", price_uzs=int(norms["work_point_uzs"]), category="santexnika",
        ))

    for role in PLUMBING_ROLES:
        if role not in roles:
            continue
        price = int(norms["work_fixture_uzs"][role])
        lines.append(_make_line(
            label=f"Ish: {_work_names(kitchen)[role]} o'rnatish",
            formula=f"{roles[role]} dona × {price:,} so'm".replace(",", " "),
            qty=roles[role], unit="dona", price_uzs=price, category="santexnika",
        ))
    owned_roles = _owned_plumbing_removals(room, catalog)
    owned_named = scan_reviewed(room) or bool(owned_roles)
    if _design_state(room).get("plumbingDemolition") is True and (roles or (owned_named and owned_roles)):
        demolition = _demolition_lines(roles, norms, kitchen)
        # Owned fixtures name the old ones themselves: the checkbox keeps only the old pipes.
        lines.extend(demolition[1:] if owned_named else demolition)
    lines.extend(_owned_fixture_removal_lines(owned_roles, norms, kitchen))
    mixers = sum(n for kind, n in part_kinds.items() if any(k.startswith("smesitel_") for k, _ in FIXTURE_PARTS[kind]))
    if mixers:
        price = int(norms["work_mixer_uzs"])
        lines.append(_make_line(
            label="Ish: smesitel o'rnatish",
            formula=f"{mixers} smesitel × {price:,} so'm".replace(",", " "),
            qty=mixers, unit="dona", price_uzs=price, category="santexnika",
        ))
    frames = part_kinds.get("toilet_wall_hung", 0)
    if frames:
        price = int(norms["work_frame_uzs"])
        lines.append(_make_line(
            label="Ish: installyatsiya o'rnatish",
            formula=f"{frames} dona × {price:,} so'm".replace(",", " "),
            qty=frames, unit="dona", price_uzs=price, category="santexnika",
        ))
        lines.extend(_frame_box_lines(frames, catalog, norms))
    showers = part_kinds.get("shower", 0) + part_kinds.get("shower_own_mixer", 0)
    if floor_drain and showers:
        price = int(norms["work_floor_drain_uzs"])
        lines.append(_make_line(
            label="Ish: trap o'rnatish",
            formula=f"{showers} dona × {price:,} so'm".replace(",", " "),
            qty=showers, unit="dona", price_uzs=price, category="santexnika",
        ))
        lines.extend(_shower_slope_lines(_shower_zones(state, catalog, names), catalog, norms))
    if machines:
        price = int(norms["work_washer_uzs"])
        lines.append(_make_line(
            label="Ish: kir yuvish mashinasini ulash",
            formula=f"{len(machines)} dona × {price:,} so'm".replace(",", " "),
            qty=len(machines), unit="dona", price_uzs=price, category="santexnika",
        ))
    if dishwashers:
        price = int(norms["work_dishwasher_uzs"])
        lines.append(_make_line(
            label="Ish: idish yuvish mashinasini ulash",
            formula=f"{len(dishwashers)} dona × {price:,} so'm".replace(",", " "),
            qty=len(dishwashers), unit="dona", price_uzs=price, category="santexnika",
        ))
    if _design_state(room).get("waterHeater") is True:
        lines.extend(_water_heater_lines(catalog, norms))
    if _design_state(room).get("waterInlet") is True:
        # Cold always comes in; hot too when a point takes it and no water heater makes it in the flat.
        hot = any(p.get("kind") == "hot" for p in points) and _design_state(room).get("waterHeater") is not True
        lines.extend(_water_inlet_lines(2 if hot else 1, catalog, norms))
    if rails:
        price = int(load_bathroom_extras_norms()["work_towel_rail_uzs"])
        lines.append(_make_line(
            label="Ish: sochiq quritgichni o'rnatish",
            formula=f"{len(rails)} dona × {price:,} so'm".replace(",", " "),
            qty=len(rails), unit="dona", price_uzs=price, category="santexnika",
        ))
    if electric_rails:
        lines.extend(_electric_rail_lines(electric_rails, catalog))
    if machines:
        lines.extend(_washer_socket_lines(len(machines), catalog))
    if dishwashers:
        lines.extend(_washer_socket_lines(len(dishwashers), catalog, "idish"))
    lines.extend(_screen_lines(_design_state(room), screen_baths, screen_showers, catalog))
    if points:
        lines.extend(_safety_lines(_is_bathroom(room), roles, catalog, norms, kitchen))
    return lines


def fan_size(room: "Room", n: dict) -> tuple[int, str | None]:
    """The fan's size (Ø mm) for the room's air (2026-11-14): volume × ``fan_air_changes`` an hour;
    Ø100 up to 100 m³/h, Ø125 up to 180, else Ø150. With no floor area, Ø100 and no working."""
    area = _float(getattr(room, "floor_area", None))
    if area <= 0:
        return 100, None
    height = _float(getattr(room, "ceiling_h", None)) or 2.7
    volume = area * height
    changes = int(n["fan_air_changes"])
    air = volume * changes
    size = 100 if air <= 100 else 125 if air <= 180 else 150
    return size, f"{area:.2f} m² × {height:.2f} m = {volume:.1f} m³ × {changes} = {air:.0f} m³/soat → Ø{size}"


def _fan_line(room: "Room", shop: "Material | None", n: dict) -> ComputedLine:
    """The fan, named by its size; the shop's tagged fan prices it, else the size's norm."""
    size, why = fan_size(room, n)
    return _piece_line(f"Tortuvchi ventilyator Ø{size}", shop, int(n["fan_uzs_by_size"][str(size)]), "ventilyatsiya", why=why)


def _fan_lines(room: "Room", catalog: "dict | None", norms_map: "dict[str, Norm]") -> list[ComputedLine]:
    """A bathroom's extractor fan (spec 2026-11-10): the fan, a fixed length of cable to the nearest
    light circuit, and the work. In every bathroom unless the user switched it off (``ventFan`` is
    exactly False). Its own category, not "elektr": that one switches on the wiring notice."""
    if not _is_bathroom(room) or _design_state(room).get("ventFan") is False:
        return []
    from app.services.bathroom_extras import load_bathroom_extras_norms

    catalog = catalog or {}
    n = load_bathroom_extras_norms()
    cable = catalog.get("kabel")
    elec_norm = norms_map.get("elektr_kabel")
    params = elec_norm.params if elec_norm and elec_norm.params else {}
    shop_price = _price_per(cable, "m")
    per_m = shop_price or int(params.get("price_per_m_uzs", ELEC_CABLE_PRICE_UZS))
    metres = int(n["fan_cable_m"])
    work = int(n["work_fan_uzs"])
    return [
        _fan_line(room, catalog.get("ventilyator"), n),
        _make_line(
            label="Elektr kabel (ventilyator)", formula=f"{metres} m × {per_m:,} so'm".replace(",", " "),
            qty=metres, unit="m", price_uzs=per_m, category="ventilyatsiya",
            is_approximate=True, warning=FAN_CABLE_NOTE, **(_shop(cable) if shop_price else {}),
        ),
        _make_line(
            label="Ish: ventilyatorni o'rnatish", formula=f"1 dona × {work:,} so'm".replace(",", " "),
            qty=1, unit="dona", price_uzs=work, category="ventilyatsiya",
        ),
    ]


def _light_lines(room: "Room", catalog: "dict[str, Material] | None" = None) -> list[ComputedLine]:
    """One line per distinct placed light fixture kind (qty = how many placed).

    Reads room.state['lights'] — the array of PlacedLight entries the studio
    saves, each optionally carrying a `type` slug from LIGHT_TYPES. Mirrors
    _furniture_lines' pricing fallback chain, minus the per-item price
    snapshot (lights have no equivalent of furniture's user-uploaded models,
    so there's nothing to snapshot a price onto).

    _electrical_line already counts these same entries as wiring *points*;
    this is the fixture purchase price, a separate cost the electrical line
    never covered.
    """
    state: dict = room.state or {}
    placed: list = state.get("lights") or []
    if not placed:
        return []

    counts: dict[str, int] = {}
    for item in placed:
        # The room's own light, counted on its scan (2026-12-19): already there, never bought.
        if not isinstance(item, dict) or is_owned(item):
            continue
        light_type = item.get("type") or DEFAULT_LIGHT_TYPE
        counts[light_type] = counts.get(light_type, 0) + 1

    lines: list[ComputedLine] = []
    for light_type, qty in sorted(counts.items()):
        shop_mat = (catalog or {}).get(f"light:{light_type}")
        shop_price = int(shop_mat.price_uzs) if shop_mat is not None else None
        price = shop_price or LIGHT_CATALOG_PRICES_UZS.get(light_type)
        is_approximate = price is None
        if price is None:
            price = LIGHT_FALLBACK_PRICE_UZS
        label = shop_mat.name_uz if shop_price else LIGHT_TYPE_NAMES.get(light_type, light_type)
        lines.append(_make_line(
            label=f"Chiroq: {label}",
            formula=f"{qty} dona × {price:,} so'm".replace(",", " "),
            qty=qty,
            unit="dona",
            price_uzs=price,
            category="chiroq",
            is_approximate=is_approximate,
            warning=(
                "Narx taxminiy — bu chiroq turi uchun aniq narx bazada yo'q."
                if is_approximate else None
            ),
            **(_shop(shop_mat) if shop_price else {}),
        ))
    return lines


# The electrician's fitting of each placed light kind (2026-12-05), by group: the norm in
# bathroom_extras_norms.json "electrics" is work_light_<group>_uzs. A floor lamp is plugged into a
# socket, not fitted, so it has no group; a kind not listed here is fitted as a ceiling light.
_LIGHT_WORK_GROUP: dict[str, str] = {
    "pendant": "hanging", "chandelier": "hanging", "track": "hanging", "led_track": "hanging",
    "ceiling": "ceiling", "led_panel": "ceiling", "led_linear": "ceiling", "bra": "ceiling", "bath": "ceiling",
    "downlight": "spot", "spotlight": "spot", "ies": "spot",
}
_LIGHT_WORK_LABELS: tuple[tuple[str, str], ...] = (
    ("hanging", "Ish: qandil yoki osma chiroq o'rnatish"),
    ("ceiling", "Ish: shift chirog'ini o'rnatish"),
    ("spot", "Ish: spot chiroq o'rnatish"),
)
_NOT_FITTED_LIGHTS: frozenset[str] = frozenset({"floor_lamp"})
# A shop's lamp placed as a model (Furniture category "lampa", 2026-12-06), by where it hangs: a
# chandelier or pendant from the ceiling is fitted as the studio's own chandelier, a bra on a wall as
# its own bra. A floor or table lamp ("pol") is plugged in.
_LAMP_WORK_GROUP: dict[str, str] = {"shift": "hanging", "devor": "ceiling"}


def _light_work_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """One «Ish: ...» line per light group with the count of its placed lights (room.state
    ['lights'], as _light_lines reads them), and of the shop's lamps placed as models (room.state
    ['furniture'] whose active catalog row is a "lampa", by its ``placement``). A lamp model is
    bought on its «Jihoz: ...» line (_furniture_lines), never on a «Chiroq: ...» one, so it is
    counted once; this is only its fitting. These are the lights' own fitting: «Ish: elektr
    nuqtalarini o'rnatish» counts only the wall devices, never a light."""
    groups: dict[str, int] = {}
    for item in (room.state or {}).get("lights") or []:
        if not isinstance(item, dict) or is_owned(item):  # the room's own: already fitted
            continue
        kind = item.get("type") or DEFAULT_LIGHT_TYPE
        if kind in _NOT_FITTED_LIGHTS:
            continue
        group = _LIGHT_WORK_GROUP.get(kind, "ceiling")
        groups[group] = groups.get(group, 0) + 1
    for item in (room.state or {}).get("furniture") or []:
        if not isinstance(item, dict) or not item.get("furniture_id"):
            continue
        row = (catalog or {}).get(furniture_catalog_key(str(item["furniture_id"])))
        if row is None or not getattr(row, "is_active", False) or getattr(row, "category", None) != "lampa":
            continue
        group = _LAMP_WORK_GROUP.get(str(getattr(row, "placement", None) or "pol"))
        if group:
            groups[group] = groups.get(group, 0) + 1
    lines = [
        _finish_work_line(label, groups[g], "dona", f"electrics.work_light_{g}_uzs", "chiroq", file="bathroom_extras")
        for g, label in _LIGHT_WORK_LABELS if groups.get(g)
    ]
    return [ln for ln in lines if ln is not None]


# The wall devices the studio places (frontend ElectricalType), in the order the estimate lists them:
# (type, label, the shop's smeta key, the norm in bathroom_extras_norms.json "electrics"). The air
# conditioner is not here: a split unit is bought and fitted by its own trade.
_ELECTRICAL_DEVICES: tuple[tuple[str, str, str, str], ...] = (
    ("socket1", "Rozetka (bitta)", "rozetka", "socket1_uzs"),
    ("socket2", "Rozetka (ikkitalik)", "rozetka_2", "socket2_uzs"),
    ("socket_media", "Media rozetka (TV, internet)", "rozetka_media", "socket_media_uzs"),
    ("socket_power", "Kuch rozetkasi (plita, 32 A)", "rozetka_kuch", "socket_power_uzs"),
    ("switch1", "Kalit (bitta)", "vyklyuchatel", "switch1_uzs"),
    ("switch2", "Kalit (ikkitalik)", "vyklyuchatel_2", "switch2_uzs"),
    ("panel", "Elektr qutisi (shchit)", "shchit", "panel_uzs"),
)


def _electrical_device_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """The placed wall devices themselves (2026-11-18), in every room: one line per type with its
    count (a shop's product under the type's key, else the norm, marked approximate), and the work
    of fitting them by the point; the panel's fitting is a bigger job and a line of its own. A
    cooker outlet runs on its own 32 A line: a breaker in the panel each and a 3×6 mm² cable to it
    (a shop's "kabel_kuch" per metre, else the norm). _electrical_line still prices the ordinary
    cable; before this the devices were never priced at all."""
    from app.services.bathroom_extras import load_bathroom_extras_norms

    catalog = catalog or {}
    placed = (room.state or {}).get("electricals") or []
    counts: dict[str, int] = {}
    for item in placed:
        if isinstance(item, dict) and isinstance(item.get("type"), str):
            counts[item["type"]] = counts.get(item["type"], 0) + 1
    n = load_bathroom_extras_norms()["electrics"]
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    lines: list[ComputedLine] = []
    for kind, label, key, norm in _ELECTRICAL_DEVICES:
        if counts.get(kind):
            lines.append(_piece_line(label, catalog.get(key), int(n[norm]), "elektr", qty=counts[kind]))

    power = counts.get("socket_power", 0)
    if power:
        lines.append(_piece_line("Avtomat 32 A (plita liniyasi)", catalog.get("avtomat_32"), int(n["breaker_32_uzs"]),
                                 "elektr", qty=power))
        cable = catalog.get("kabel_kuch")
        shop_price = _price_per(cable, "m")
        per_m = shop_price or int(n["power_cable_m_uzs"])
        run = int(n["power_cable_m"])
        lines.append(_make_line(
            label="Elektr kabel 3×6 mm² (plita liniyasi)",
            formula=f"{power} dona × {run} m = {power * run} m × {fmt(per_m)} so'm",
            qty=power * run, unit="m", price_uzs=per_m, category="elektr", is_approximate=True,
            **(_shop(cable) if shop_price else {}),
        ))

    points = sum(counts.get(kind, 0) for kind, *_ in _ELECTRICAL_DEVICES if kind != "panel")
    if points:
        work = int(n["work_point_uzs"])
        lines.append(_make_line(label="Ish: elektr nuqtalarini o'rnatish", formula=f"{points} nuqta × {fmt(work)} so'm",
                                qty=points, unit="dona", price_uzs=work, category="elektr"))
    if counts.get("panel"):
        work = int(n["work_panel_uzs"])
        lines.append(_make_line(label="Ish: elektr qutisini o'rnatish", formula=f"{counts['panel']} dona × {fmt(work)} so'm",
                                qty=counts["panel"], unit="dona", price_uzs=work, category="elektr"))
    return lines


def _electrical_line(
    room: "Room",
    norms_map: "dict[str, Norm]",
    wiring_meters: float | None = None,
    cable: "Material | None" = None,
) -> ComputedLine | None:
    """Electrical cable estimate.

    Prefers *wiring_meters* — the real cable run measured off the placed
    layout and stored on ``room_electrical.wiring_meters``. Falls back to
    counting placed points
    from room.state (keys: 'electricals' and 'lights', saved by StudioPage)
    and multiplying by an average per-point run. With neither there is no
    cable to buy and no line (None): the old guess of 8 points billed
    cable for points nobody placed (phone QA 2026-12 K11).

    The callers hand ``wiring_meters`` in rather than reading it off the
    ORM here on purpose: this module is sync and pure, and a lazy-loaded
    relationship inside it raises MissingGreenlet under the async session.
    """
    elec_norm = norms_map.get("elektr_kabel")
    elec_params = elec_norm.params if elec_norm and elec_norm.params else {}
    avg_run_m = float(elec_params.get("avg_run_m", ELEC_AVG_RUN_M))
    slack = float(elec_params.get("slack", ELEC_SLACK))
    price_per_m = int(elec_params.get("price_per_m_uzs", ELEC_CABLE_PRICE_UZS))
    # The shop's cable (per metre, or a coil of known length) beats the norm's default price.
    shop_price = _price_per(cable, "m")
    shop = _shop(cable) if shop_price else {}
    if shop_price:
        price_per_m = shop_price

    norm_warning_suffix = (
        f" {APPROXIMATE_NORM_NOTE}" if elec_norm is None else ""
    )

    # A measured plan beats any per-point average: use it verbatim. A stored
    # run is a measurement of the routed cable WITH its reserve already in it,
    # so the `slack` factor must NOT be applied again here — that would bill
    # the same reserve twice. Cable is bought by the whole metre, so the
    # measured run is rounded up exactly like the estimate is.
    measured_m = _float(wiring_meters)
    if measured_m > 0:
        cable_m = math.ceil(measured_m)
        return _make_line(
            label="Elektr kabel",
            formula=(
                f"Joylashtirilgan sxema bo'yicha o'lchangan "
                f"({measured_m:.2f} m, zaxira bilan) = {cable_m} m"
            ),
            qty=cable_m,
            unit="m",
            price_uzs=price_per_m,
            category="elektr",
            is_approximate=False,
            **shop,
            warning=(
                "Kabel uzunligi joylashtirilgan elektr sxemasi bo'yicha "
                "o'lchangan. Elektrik sxemasini elektrik ustasi bilan "
                f"tasdiqlang.{norm_warning_suffix}"
            ),
        )

    # Derive point count from user-placed electricals and ceiling lights.
    state: dict = room.state or {}
    placed_electricals = state.get("electricals") or []
    # The room's own lights (counted on its scan) are wired already.
    placed_lights = [x for x in state.get("lights") or [] if not is_owned(x)]
    actual_count = len(placed_electricals) + len(placed_lights)

    # No point placed and no measured run: no cable. Billing a guessed 8 points here put
    # cable in the estimate of every room, electrics or not (phone QA 2026-12 K11).
    if actual_count == 0:
        return None
    elec_points = actual_count
    is_approximate = False
    warning_text = (
        "Elektr kabel hisob-kitobi haqiqiy nuqtalar soniga asoslanadi. "
        f"Elektrik sxemasini elektrik ustasi bilan tasdiqlang.{norm_warning_suffix}"
    )

    cable_m = math.ceil(elec_points * avg_run_m * slack)
    return _make_line(
        label="Elektr kabel",
        formula=(
            f"{elec_points} nuqta × {avg_run_m} m × "
            f"{slack} (zaxira) = {cable_m} m"
        ),
        qty=cable_m,
        unit="m",
        price_uzs=price_per_m,
        category="elektr",
        is_approximate=is_approximate,
        warning=warning_text,
        **shop,
    )


def _ceiling_finish_lines(
    room: "Room", norms_map: "dict[str, Norm]", catalog: dict, ceiling_state: str | None,
) -> list[ComputedLine]:
    """The ceiling's own finish (2026-11-18), whatever is built under it (the bare slab or a
    board ceiling): primed until it is puttied, then painted, with the painter's work, over the
    floor's area. A bathroom's paint is a moisture-resistant one. The paint is the shop's median
    (nobody picks a ceiling paint yet), else the fallback price; approximate either way."""
    from app.services.tile_work import load_tile_norms

    area = _float(room.floor_area)
    if area <= 0:
        return []
    wet = _is_bathroom(room)
    head = "Namga chidamli shift bo'yog'i" if wet else "Shift bo'yog'i"
    lines: list[ComputedLine] = []

    if stage_index(ceiling_state) < stage_index(STAGE_SHPAKLOVKA):
        grunt_norm = norms_map.get("grunt")
        params = grunt_norm.params if grunt_norm and grunt_norm.params else {}
        rate = float(params.get("rate_kg_m2", PRIMER_RATE_KG_M2))
        bag_kg, bag_price = int(params.get("bag_kg", PRIMER_BAG_KG)), int(params.get("bag_price_uzs", PRIMER_BAG_PRICE_UZS))
        material = catalog.get("grunt")
        shop = _primer_from_shop(material)
        label = f"Shift grunti (asosiy qatlam) {bag_kg} kg qop"
        pack_unit, line_unit = "kg", "qop"
        if shop:
            bag_kg, pack_unit, bag_price, own_rate = shop
            rate = own_rate or rate
            label = f"Shift grunti: {_named(material.name_uz, f'{bag_kg:g} {pack_unit}')}"
            line_unit = "dona" if pack_unit == "litr" else "qop"
        kg = math.ceil(area * rate)
        bags = max(1, math.ceil(kg / bag_kg))
        lines.append(_make_line(
            label=label, formula=f"{area:.1f} m² × {rate:g} {pack_unit}/m² = {kg} {pack_unit} → {bags} {line_unit}",
            qty=bags, unit=line_unit, price_uzs=bag_price, category="shift_boyoq",
            is_approximate=grunt_norm is None, warning=APPROXIMATE_NORM_NOTE if grunt_norm is None else None,
            **(_shop(material) if shop else {}),
        ))

    paint = catalog.get("finish:boyoq")
    if paint is not None:
        lines.append(_paint_only_line(
            paint, norms_map.get("boyoq"), area, [], is_approximate=True, warning=FINISH_STAND_IN_NOTE,
            label_head=head, category="shift_boyoq",
        ))
    else:
        line = _paint_only_line(
            _PaintMaterialLike("", PAINT_FALLBACK_PRICE_PER_LITER_UZS), norms_map.get("boyoq"), area, [],
            is_approximate=True, warning="Material tanlanmagan — taxminiy narx ishlatildi.",
            label_head=head, category="shift_boyoq",
        )
        line.label = f"{head} (material tanlanmagan)"
        lines.append(line)

    work = int(load_tile_norms()["work_ceiling_paint_m2_uzs"])
    qty = _round2(area)
    lines.append(_make_line(
        label="Ish: shiftni bo'yash", formula=f"{_qty_text(qty)} m² × {work:,} so'm".replace(",", " "),
        qty=qty, unit="m²", price_uzs=work, category="shift_boyoq",
    ))
    return lines


# ---------------------------------------------------------------------------
# Part D (2026-12-06): a stretch ceiling and the room's radiators
# ---------------------------------------------------------------------------

STRETCH_CEILING_DESIGN = "stretch"
STRETCH_FINISH_LABELS: dict[str, str] = {"matte": "Natyajnoy shift (mat)", "glossy": "Natyajnoy shift (yaltiroq)"}
STRETCH_NOTE = "Taxminiy hisob — baget va kesimlar xona shakliga qarab farq qiladi, ustaga tasdiqlang."
# Lights that are not cut into the ceiling: a floor lamp stands on the floor, a sconce hangs on a wall.
_NO_CEILING_HOLE_LIGHTS: frozenset[str] = frozenset({"floor_lamp", "bra"})
RADIATOR_MAX_SECTIONS = 40


def _is_stretch_ceiling(room: "Room") -> bool:
    cfg = _design_state(room).get("ceiling")
    return isinstance(cfg, dict) and cfg.get("design") == STRETCH_CEILING_DESIGN


def _stretch_finish(room: "Room") -> str:
    """'glossy' when the user picked a glossy film, else 'matte' (the default)."""
    cfg = _design_state(room).get("ceiling") or {}
    settings = cfg.get("settings") if isinstance(cfg, dict) else None
    return "glossy" if isinstance(settings, dict) and settings.get("finish") == "glossy" else "matte"


def _ceiling_light_count(room: "Room") -> int:
    """The placed lights that hang from the ceiling, each one a ring cut into a stretch film."""
    count = 0
    for item in (room.state or {}).get("lights") or []:
        if not isinstance(item, dict) or item.get("wallId"):
            continue
        if (item.get("type") or DEFAULT_LIGHT_TYPE) in _NO_CEILING_HOLE_LIGHTS:
            continue
        count += 1
    return count


def _stretch_ceiling_lines(room: "Room", film: "Material | None" = None) -> list[ComputedLine]:
    """A stretch ceiling (part D): the film with its baguette over the ceiling's area (the floor's),
    priced by finish, its fitting by the same m², and a ring cut for each ceiling light. It is the
    ceiling's finish, so no primer, paint or board is priced with it (compute_estimate).

    *film*: the shop film the user picked in the Studio (2026-12-14), sold per m²; it prices the
    film at its own price. Only a pick does: a shop's cheapest film is no stand-in, as its colour
    and gloss are the user's choice and the norm is already per finish."""
    from app.services.norm_overrides import merged

    area = _float(room.floor_area)
    if area <= 0:
        return []
    norms = merged("finish_work")["stretch_ceiling"]
    finish = _stretch_finish(room)
    qty = _round2(area)
    shop_price = _price_per(film, "m2")
    if shop_price:
        price = shop_price
        label, shop, approximate = f"Natyajnoy shift: {film.name_uz}", _shop(film), False
    else:
        price = int(norms[f"{finish}_m2_uzs"])
        label, shop, approximate = STRETCH_FINISH_LABELS[finish], {}, True
    lines = [_make_line(
        label=label, formula=f"{_qty_text(qty)} m² × {price:,} so'm".replace(",", " "),
        qty=qty, unit="m²", price_uzs=price, category="shift", is_approximate=approximate, warning=STRETCH_NOTE,
        **shop,
    )]
    lines.append(_finish_work_line(
        "Ish: natyajnoy shift o'rnatish", area, "m²", "stretch_ceiling.work_m2_uzs", "shift",
    ))
    holes = _ceiling_light_count(room)
    if holes:
        lines.append(_finish_work_line(
            "Ish: natyajnoy shiftga chiroq teshigi", holes, "dona", "stretch_ceiling.work_light_hole_uzs", "shift",
        ))
    return [ln for ln in lines if ln is not None]


def valid_radiators(room: "Room") -> list[dict]:
    """designState.radiators that hang on a wall the room has, with a whole number of sections
    (1..RADIATOR_MAX_SECTIONS) — the studio's lib/radiator saneRadiators rule."""
    from app.services.plumbing import _room_walls

    raw = _design_state(room).get("radiators")
    if not isinstance(raw, list):
        return []
    walls = {w["id"] for w in _room_walls(getattr(room, "geometry", None))}
    out = []
    for r in raw:
        if not isinstance(r, dict) or not isinstance(r.get("id"), str) or r.get("wallId") not in walls:
            continue
        sections = r.get("sections")
        if isinstance(sections, bool) or not isinstance(sections, (int, float)) or not math.isfinite(sections):
            continue
        if int(sections) != sections or not 1 <= sections <= RADIATOR_MAX_SECTIONS:
            continue
        out.append(r)
    return out


def _picked_radiator_line(product: "Material", n: int, sections: int, per: str) -> ComputedLine | None:
    """«Radiator: <name>» for the shop radiator the user picked (2026-12-14): a sectional one (its
    ``sections`` as the piece is sold) priced per section over every section in the room, a steel
    panel per radiator. None when the product says neither (it then cannot be priced)."""
    price = int(getattr(product, "price_uzs", 0) or 0)
    sold_sections = getattr(product, "sections", None)
    if price <= 0:
        return None
    if sold_sections:
        per_section = round(price / int(sold_sections))
        return _make_line(
            label=f"Radiator: {product.name_uz}",
            formula=f"{per} seksiya × {per_section:,} so'm".replace(",", " "),
            qty=sections, unit="dona", price_uzs=per_section, category="santexnika", is_approximate=False,
            **_shop(product),
        )
    if getattr(product, "width_mm", None) and getattr(product, "height_mm", None):
        return _make_line(
            label=f"Radiator: {product.name_uz}",
            formula=f"{n} radiator × {price:,} so'm".replace(",", " "),
            qty=n, unit="dona", price_uzs=price, category="santexnika", is_approximate=False, **_shop(product),
        )
    return None


def _radiator_lines(room: "Room", product: "Material | None" = None) -> list[ComputedLine]:
    """The room's radiators (part D): their sections, one connection kit (two valves, an air valve,
    brackets and a few metres of pipe) and one fitting per radiator, from finish_work_norms.json
    "radiator" laid over with the admin's values.

    *product*: the shop radiator the user picked in the Studio (2026-12-14); it prices the radiators
    in place of the norm's sections. Only a pick does: a sectional radiator and a steel panel are
    priced on different bases, and which one is the user's choice."""
    from app.services.norm_overrides import merged

    radiators = valid_radiators(room)
    if not radiators:
        return []
    norms = merged("finish_work")["radiator"]
    n = len(radiators)
    sections = int(sum(r["sections"] for r in radiators))
    section_price, kit_price = int(norms["section_uzs"]), int(norms["kit_uzs"])
    per = " + ".join(str(int(r["sections"])) for r in radiators) + f" = {sections}" if n > 1 else str(sections)
    shop_line = _picked_radiator_line(product, n, sections, per) if product is not None else None
    lines = [
        shop_line or _make_line(
            label="Radiator seksiyasi (bimetall)",
            formula=f"{per} seksiya × {section_price:,} so'm".replace(",", " "),
            qty=sections, unit="dona", price_uzs=section_price, category="santexnika", is_approximate=True,
            warning=EXTRAS_NORM_NOTE,
        ),
        _make_line(
            label="Radiator ulash to'plami (kran, kronshteyn, quvur)",
            formula=f"{n} radiator × {kit_price:,} so'm".replace(",", " "),
            qty=n, unit="komplekt", price_uzs=kit_price, category="santexnika", is_approximate=True,
        ),
    ]
    work = _finish_work_line("Ish: radiator o'rnatish", n, "dona", "radiator.work_uzs", "santexnika")
    if work is not None:
        lines.append(work)
    return lines


def _ceiling_construction_lines(
    room: "Room",
    norms_map: "dict[str, Norm]",
    catalog: "dict[str, Material] | None" = None,
    picked: "frozenset[str] | set[str]" = frozenset(),
) -> list[ComputedLine]:
    """Suspended-ceiling construction: gips karton box + karkas profili, plus
    a hidden LED strip line when the design uses one.

    Reads ``room.state['designState']['ceiling'] = {"design":
    <CeilingDesignId>, "settings": {...}}`` — saved by the studio's "Shift"
    tab (frontend/src/lib/ceilingDesigns.ts) under the nested designState key
    (see ``_design_state``). A "non_drop" design (or no ceiling config
    recorded at all) means the structural slab is left bare: nothing built,
    nothing priced.

    This is a deliberate simplification of the frontend's exact box geometry
    (``buildCeilingParts``) down to area/perimeter formulas — full vs.
    ring-only panel area depending on the design — good enough for a
    material estimate but never exact, so every line here is flagged
    approximate — unless the user picked the product (``picked``, keys of
    ``catalog``): its price is then the shop's own, and the quantity note stays.
    """
    ceiling_cfg = _design_state(room).get("ceiling")
    if not isinstance(ceiling_cfg, dict):
        return []
    design_id = str(ceiling_cfg.get("design") or "non_drop")
    if design_id == "non_drop":
        return []

    settings: dict = ceiling_cfg.get("settings") or {}
    perimeter = _float(room.perimeter)
    floor_area = _float(room.floor_area)
    border_m = float(settings.get("border", 420)) / 1000.0
    has_strip = bool(settings.get("strip", True))

    if design_id in FULL_DROP_CEILING_DESIGNS:
        panel_area = floor_area
    elif design_id in RING_ONLY_CEILING_DESIGNS:
        panel_area = perimeter * border_m
    elif design_id == "double_layer":
        # Full first layer plus a ring-shaped second layer at the perimeter.
        panel_area = floor_area + perimeter * border_m
    else:
        # Unrecognised id (future design) — a full drop is the safer
        # over-estimate rather than silently pricing nothing.
        panel_area = floor_area

    shift_norm = norms_map.get("shift_karton")
    shift_params = shift_norm.params if shift_norm and shift_norm.params else {}
    sheet_m2 = float(shift_params.get("sheet_m2", DRYWALL_SHEET_M2))
    waste = float(shift_params.get("waste_factor", DRYWALL_WASTE))
    sheet_price = int(shift_params.get("sheet_price_uzs", DRYWALL_SHEET_PRICE_UZS))
    norm_warning_suffix = (
        f" {APPROXIMATE_NORM_NOTE}" if shift_norm is None else ""
    )

    lines: list[ComputedLine] = []
    catalog = catalog or {}

    if panel_area > 0:
        # The shop's own board: a sheet of known area at one price, or priced per m².
        board = catalog.get("gipsokarton")
        board_sheet_m2 = _pack_of(board, "m2") if str(getattr(board, "unit", "")) in _SOLD_BY_PACK_UNITS else None
        board_per_m2 = _price_per(board, "m2") if str(getattr(board, "unit", "")) == "m2" else None
        board_label, board_shop = "Shift gipsokartoni", {}
        board_exact = "gipsokarton" in picked and bool(board_sheet_m2 or board_per_m2)
        if board_sheet_m2:
            sheet_m2, sheet_price = board_sheet_m2, int(board.price_uzs)
            board_label, board_shop = f"Shift: {board.name_uz}", _shop(board)
        sheets = math.ceil(panel_area * waste / sheet_m2)
        board_qty, board_unit = sheets, "list"
        board_formula = (
            f"{panel_area:.1f} m² × {waste:.2f} (chiqindi) "
            f"÷ {sheet_m2:.1f} m²/list = {sheets} list"
        )
        if board_per_m2:
            board_qty, board_unit = round(panel_area * waste, 2), "m²"
            sheet_price = board_per_m2
            board_label, board_shop = f"Shift: {board.name_uz}", _shop(board)
            board_formula = f"{panel_area:.1f} m² × {waste:.2f} (chiqindi) = {board_qty:.2f} m²"
        lines.append(_make_line(
            label=board_label,
            formula=board_formula,
            qty=board_qty,
            unit=board_unit,
            price_uzs=sheet_price,
            category="shift",
            **board_shop,
            is_approximate=not board_exact,
            warning=(
                "Taxminiy hisob — shift konstruksiyasi murakkab shakl, "
                f"ustaga tasdiqlang.{norm_warning_suffix}"
            ),
        ))

        profile_m = math.ceil(perimeter * 2)
        profile = catalog.get("profil")
        profile_exact = "profil" in picked and bool(_price_per(profile, "m"))
        lines.append(_make_line(
            label=f"Shift profili: {profile.name_uz}" if profile_exact else "Shift profili (karkas)",
            formula=f"Perimetr {perimeter:.2f} m × 2 (yuqori/pastki karkas) = {profile_m} m",
            qty=profile_m,
            unit="m",
            price_uzs=_price_per(catalog.get("profil"), "m") or PROFILE_PRICE_PER_M_UZS,
            category="shift",
            **(_shop(catalog.get("profil")) if _price_per(catalog.get("profil"), "m") else {}),
            is_approximate=not profile_exact,
            warning="Taxminiy hisob — karkas miqdorini ustaga tasdiqlang.",
        ))
        # The frame and its boards, over the board's own area: approximate as the board line is.
        ceiling_work = _finish_work_line(
            "Ish: gipsokarton shift yig'ish", panel_area, "m²", "work_board_ceiling_m2_uzs", "shift",
            is_approximate=not board_exact,
            warning=None if board_exact else "Taxminiy hisob — karkas miqdorini ustaga tasdiqlang.",
        )
        if ceiling_work is not None:
            lines.append(ceiling_work)

    if has_strip and perimeter > 0:
        strip_m = math.ceil(perimeter)
        strip = catalog.get("led_lenta")
        strip_exact = "led_lenta" in picked and bool(_price_per(strip, "m"))
        lines.append(_make_line(
            label=f"LED lenta: {strip.name_uz}" if strip_exact else "LED lenta (shift nishi)",
            formula=f"Perimetr {perimeter:.2f} m ≈ {strip_m} m lenta",
            qty=strip_m,
            unit="m",
            price_uzs=_price_per(catalog.get("led_lenta"), "m") or LED_STRIP_PRICE_PER_M_UZS,
            category="shift",
            **(_shop(catalog.get("led_lenta")) if _price_per(catalog.get("led_lenta"), "m") else {}),
            is_approximate=not strip_exact,
            warning="Taxminiy hisob — lenta uzunligi dizayn shakliga qarab farq qiladi.",
        ))
        strip_work = _finish_work_line(
            "Ish: LED lenta o'rnatish", strip_m, "m", "electrics.work_led_strip_m_uzs", "shift",
            is_approximate=not strip_exact, file="bathroom_extras",
        )
        if strip_work is not None:
            lines.append(strip_work)

    return lines


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def recompute_totals(lines: list[ComputedLine]) -> ComputedEstimate:
    """Roll a (possibly post-processed) line list up into a full
    ComputedEstimate. Shared by compute_estimate's own return and by the
    router's async AI-price-backfill pass (app.services.smeta_ai) — that
    pass mutates a line's price in place after compute_estimate returns
    and needs the exact same totals formula re-applied, not a hand-rolled
    duplicate that could drift from it.
    """
    total_exact_uzs = sum(ln.subtotal_uzs for ln in lines if not ln.is_approximate)
    total_approx_uzs = sum(ln.subtotal_uzs for ln in lines if ln.is_approximate)
    total_uzs = total_exact_uzs + total_approx_uzs
    total_min = int(total_uzs * 0.9)
    # Wider band on the approximate portion — its price is a guess, so the
    # upper bound should reflect that it could run considerably higher.
    total_max = int((total_exact_uzs + total_approx_uzs * 1.3) * 1.1)
    # has_electrical: any electrical line at all (none with no point placed).
    # electrical_confirmed: one not flagged approximate.
    has_electrical = any(ln.category == "elektr" for ln in lines)
    electrical_confirmed = any(
        ln.category == "elektr" and not ln.is_approximate for ln in lines
    )

    return ComputedEstimate(
        lines=lines,
        total_exact_uzs=total_exact_uzs,
        total_approx_uzs=total_approx_uzs,
        total_uzs=total_uzs,
        total_min=total_min,
        total_max=total_max,
        has_electrical=has_electrical,
        electrical_confirmed=electrical_confirmed,
    )


def compute_estimate(
    room: "Room",
    materials_map: dict[str, "Material"],
    norms_map: dict[str, "Norm"],
    current_state: str | None = None,
    floor_state: str | None = None,
    ceiling_state: str | None = None,
    wiring_meters: float | None = None,
    catalog: "dict[str, Material] | None" = None,
) -> ComputedEstimate:
    """Compute a full smeta for *room*.

    Parameters
    ----------
    room:
        SQLAlchemy Room ORM instance with all area fields populated.
    materials_map:
        Mapping of ``str(material.id)`` to Material ORM objects.
        Should contain every material referenced by ``room.surfaces``.
    norms_map:
        Mapping of ``norm.material_key`` to Norm ORM objects.
    current_state:
        Construction-progress stage (see STAGE_ORDER). Callers should always
        pass the room's real RoomState (routers default to "xom" — raw
        shell — when a room has none yet). Prep stages already completed
        (suvoq / grunt+shpatlyovka) are skipped — this is the "delta"
        mechanic. Omitting it (``None``) is treated as "xom", the safest
        default: every prep line is included rather than silently skipped.
        See app.services.delta.compute_delta for the full
        current-vs-finished comparison built on top of this.
    floor_state / ceiling_state:
        Optional per-surface overrides. When a surface's stage is already
        "tayyor" (finished), its material line is skipped entirely — the
        surface already exists and needs no further material spend.
    wiring_meters:
        The cable run measured off the room's placed electrical layout
        (``room_electrical.wiring_meters``, a Numeric that arrives as
        Decimal). Callers must load it eagerly and pass it in — this
        function is sync and pure and never touches the DB. Omitting it
        falls back to the per-point average estimate.

    catalog:
        The shop products the estimate prices its own lines from, by ``smeta_key``
        ("suvoq", "grunt", "shpatlyovka", "plintus", "kabel", "gipsokarton", "profil",
        "led_lenta", "light:<type>"): the cheapest active product for each, see
        app.services.estimate_catalog; and, under furniture_catalog_key(id), the shop
        Furniture rows placed in the room (priced and named from the row). A line whose key is missing (or whose product
        does not say how much a pack holds) keeps the norm/constant price and its
        "taxminiy" flag, exactly as before.

    Returns
    -------
    ComputedEstimate
        All line items and rolled-up totals.  No DB writes.
    """
    surfaces: dict[str, str] = room.surfaces or {}
    # The building materials the user picked in the studio (2026-12-14, seller step 7) price their keys
    # everywhere the estimate uses them, in place of the cheapest.
    catalog = {**(catalog or {}), **{k: v for k, v in _picked_products(surfaces, materials_map).items()
                                     if k in BUILDING_PICKABLE_KEYS}}
    lines: list[ComputedLine] = []

    # Identify wall vs floor surfaces
    wall_mids = {
        v for k, v in surfaces.items()
        if _is_wall_surface_key(k) and v
    }
    floor_mid: str | None = surfaces.get("floor")

    wall_materials: list = [
        materials_map[mid] for mid in wall_mids if mid in materials_map
    ]
    wall_categories: set[str] = {m.category for m in wall_materials}

    # Wall surfaces map: wall_key -> material_id (includes 'ALL' key)
    wall_surfaces_map: dict[str, str] = {
        k: v for k, v in surfaces.items()
        if _is_wall_surface_key(k) and v
    }

    wall_coverings_state: dict = _design_state(room).get("wallCoverings", {})
    has_any_oboy = any(
        isinstance(c, dict) and c.get("kind") == "oboy"
        for c in wall_coverings_state.values()
    )
    # Mirrors has_any_oboy: a painted wall recorded only in wallCoverings
    # (the normal studio flow — see DesignPanel's paint picker) must trigger
    # prep and the paint finish line even when `surfaces` never resolved to
    # a real boyoq Material at all. Before this, "boyoq" in wall_categories
    # was the ONLY paint gate — derived solely from `surfaces` — so a room
    # painted through the studio's actual paint picker got no prep and no
    # paint line whatsoever, because nothing in that flow ever wrote to
    # `surfaces`.
    has_any_paint = any(
        isinstance(c, dict) and c.get("kind") == "paint"
        for c in wall_coverings_state.values()
    ) or bool(_tile_above_areas(room))
    # Same reasoning again for a custom-uploaded photo wallpaper ("texture"
    # kind) — it needs plaster/primer/putty under it exactly like oboy does,
    # even though its finish line itself can't be priced deterministically
    # (see _texture_line below).
    has_any_texture = any(
        isinstance(c, dict) and c.get("kind") == "texture"
        for c in wall_coverings_state.values()
    )
    needs_wall_prep = bool(wall_categories) or has_any_oboy or has_any_paint or has_any_texture

    # Demolition, screed and debris the client chose in the studio (2026-12-06), first in the order
    # work is done and whatever the stage.
    lines.extend(_extra_work_lines(room, catalog))

    # ------------------------------------------------------------------ #
    # 0. Wall prep (suvoq → shpaklovka) — delta-gated, computed ONCE      #
    #    regardless of whether the finish is paint or wallpaper, so       #
    #    mixed-finish rooms never double-count prep material.             #
    # ------------------------------------------------------------------ #
    # The plaster chosen in the Suvoq stage (a layer, or the shop product): a line of its own
    # even before any wall finish is picked (phone QA 2026-12 K11). Primer and putty still
    # come with a finish only.
    plaster_mm = plaster_thickness_mm(room)
    plaster_pick = _picked_products(surfaces, materials_map).get("suvoq")
    plaster_chosen = plaster_mm is not None or plaster_pick is not None
    if (needs_wall_prep or plaster_chosen) and _float(room.net_wall_area) > 0:
        idx = stage_index(current_state)
        net_wall = _float(room.net_wall_area)
        if idx < stage_index(STAGE_SUVOQ):
            lines.append(_plaster_line(room, norms_map, plaster_pick or catalog.get("suvoq"), plaster_mm))
            lines.append(_finish_work_line("Ish: devorni suvoqlash", net_wall, "m²", "work_plaster_m2_uzs", "suvoq"))
        if needs_wall_prep and idx < stage_index(STAGE_SHPAKLOVKA):
            lines.append(_grunt_line(room, norms_map, catalog.get("grunt")))
            lines.append(_finish_work_line("Ish: devorni gruntlash", net_wall, "m²", "work_primer_m2_uzs", "grunt"))
            tiled_m2 = sum(a for _, a in _tile_wall_areas(room))
            putty = _putty_line(room, norms_map, catalog.get("shpatlyovka"), tiled_m2)
            if putty is not None:
                lines.append(putty)
                lines.append(_finish_work_line(
                    "Ish: devorni shpatlyovkalash", net_wall - tiled_m2, "m²", "work_putty_m2_uzs", "shpatlyovka",
                ))

    # ------------------------------------------------------------------ #
    # 1. Paint (boyoq) finish — triggered by EITHER a resolved boyoq       #
    #    Material in `surfaces` OR a "paint" kind recorded in the studio's #
    #    wallCoverings state (the normal flow — see has_any_paint above).  #
    #    A group that resolves no boyoq material at all (neither its own  #
    #    nor a same-room fallback) still gets a line, flagged approximate #
    #    at a hardcoded per-litre price — never silently dropped.         #
    # ------------------------------------------------------------------ #
    if has_any_paint or "boyoq" in wall_categories:
        boyoq_materials_in_room = [m for m in wall_materials if m.category == "boyoq"]
        fallback_boyoq_mat = boyoq_materials_in_room[0] if boyoq_materials_in_room else None
        boyoq_norm = norms_map.get("boyoq")
        painted_m2 = 0.0
        for mat_id, area, wall_ids in _painted_wall_areas(room, wall_surfaces_map, materials_map):
            if area <= 0:
                continue
            painted_m2 += area
            material = materials_map.get(mat_id) if mat_id else None
            if material is not None and material.category == "boyoq":
                lines.append(_paint_only_line(material, boyoq_norm, area, wall_ids))
            elif fallback_boyoq_mat is not None:
                lines.append(_paint_only_line(fallback_boyoq_mat, boyoq_norm, area, wall_ids))
            elif catalog.get("finish:boyoq") is not None:
                lines.append(_paint_only_line(
                    catalog["finish:boyoq"], boyoq_norm, area, wall_ids,
                    is_approximate=True, warning=FINISH_STAND_IN_NOTE,
                ))
            else:
                stand_in = _PaintMaterialLike(
                    "Bo'yoq (material tanlanmagan)", PAINT_FALLBACK_PRICE_PER_LITER_UZS,
                )
                lines.append(_paint_only_line(
                    stand_in, boyoq_norm, area, wall_ids,
                    is_approximate=True,
                        warning=(
                            "Material tanlanmagan — taxminiy narx ishlatildi. "
                            "Devor uchun bo'yoq tanlang."
                        ),
                    ))
        # The painter's work over every painted wall at once (the ceiling's is its own line).
        lines.append(_finish_work_line("Ish: devorni bo'yash", painted_m2, "m²", "work_wall_paint_m2_uzs", "boyoq"))

    # ------------------------------------------------------------------ #
    # 2. Wallpaper (oboy) finish — per-wall from design state             #
    # ------------------------------------------------------------------ #
    if has_any_oboy:
        oboy_norm = norms_map.get("oboy")
        lines.extend(_wallpaper_lines(
            room, wall_surfaces_map, materials_map, oboy_norm, norms_map, catalog.get("finish:oboy"),
        ))

    # ------------------------------------------------------------------ #
    # 2b. Custom photo wallpaper ("texture") — no catalog price exists;   #
    #     always emitted needing an AI price (see recompute_totals /      #
    #     app.services.smeta_ai for how the router backfills it).         #
    # ------------------------------------------------------------------ #
    # A kitchen backsplash (spec 2026-11-14): its own lines; a tiled wall it covers is not tiled twice.
    splash_lines, splash_tile_m2, splash_cover = _backsplash_lines(room, catalog or {})
    tiled = [(wall, max(0.0, area - splash_cover.get(wall, 0.0))) for wall, area in _tile_wall_areas(room)]
    wall_tile_m2 = sum(area for _, area in tiled)
    if has_any_texture:
        # A shop's wallpaper from the library is priced by the roll; a user's own photo
        # has no price and keeps the AI-priced placeholder.
        shop_lines, priced_urls = _shop_wallpaper_lines(room, catalog)
        lines.extend(shop_lines)
        for url, area, wall_ids in _texture_wall_areas(room):
            if area <= 0 or url in priced_urls:
                continue
            lines.append(_texture_line(url, area, wall_ids))
        # Wall tile is a texture to the studio, but it is bought by the square metre.
        if wall_tile_m2 > 0:
            lines.extend(_wall_tile_lines(room, tiled, catalog, materials_map))

    # Hanging the wallpaper, a shop's roll or the user's own print alike (2026-12-05).
    lines.append(_finish_work_line("Ish: oboy yopishtirish", _wallpaper_wall_m2(room), "m²", "work_wallpaper_m2_uzs", "oboy"))

    # ------------------------------------------------------------------ #
    # 3. Floor covering — skipped entirely when floor_state is finished   #
    # ------------------------------------------------------------------ #
    floor_already_done = floor_state == "tayyor"
    floor_mat = materials_map.get(floor_mid) if floor_mid else None
    # The shop products the user picked in the studio for the estimate's own lines; a plinth pick
    # (2026-12-14) prices the skirting in place of the cheapest one.
    picked = _picked_products(surfaces, materials_map)
    plinth = picked.get("plintus") or catalog.get("plintus")
    if floor_mat is None and not floor_already_done:
        lines.extend(_designed_floor_lines(room, norms_map, {**catalog, "plintus": plinth} if plinth else catalog))
    if floor_mat is not None and not floor_already_done:
        if floor_mat.category in ("laminat", "parket"):
            laminat_norm = norms_map.get("laminat") or norms_map.get("parket")
            if _float(room.floor_area) > 0:
                lines.extend(_laminate_lines(room, floor_mat, laminat_norm, norms_map, plinth))
        elif floor_mat.category == "plitka":
            if _float(room.floor_area) > 0:
                lines.extend(_tile_lines(room, floor_mat, norms_map, plinth))

    # 3a. Tile work: adhesive, grout and laying, for the floor and wall tile together.
    lines.extend(splash_lines)
    lines.extend(_tile_work_lines(_floor_tile_area_m2(room, floor_mat, floor_already_done), wall_tile_m2, catalog, splash_tile_m2))
    # 3a'. A bathroom is waterproofed whatever it is finished in.
    lines.extend(_waterproofing_lines(room, catalog, floor_already_done))
    # 3a''. An electric heated floor under the tile, when ticked (2026-11-18).
    lines.extend(_heated_floor_lines(room, catalog or {}, floor_already_done))

    # ------------------------------------------------------------------ #
    # 3b. Ceiling construction — skipped entirely when ceiling_state is   #
    #     finished, same reasoning as floor_already_done above.           #
    # ------------------------------------------------------------------ #
    ceiling_catalog = {**catalog, **picked}
    ceiling_already_done = ceiling_state == "tayyor"
    if not ceiling_already_done and _is_stretch_ceiling(room):
        # A stretch ceiling is the ceiling's finish: no board, primer or paint under it (part D).
        lines.extend(_stretch_ceiling_lines(room, picked.get("natyajnoy")))
    elif not ceiling_already_done:
        lines.extend(_ceiling_construction_lines(room, norms_map, ceiling_catalog, set(picked)))
        lines.extend(_ceiling_finish_lines(room, norms_map, ceiling_catalog, ceiling_state))

    # The cornice the studio draws (a choice of its own, made by the user or a ready-made
    # style), so it is listed whatever stage the ceiling itself is at.
    galtel = _galtel_line(room, ceiling_catalog.get("galtel"))
    if galtel is not None:
        lines.append(galtel)
        lines.append(_galtel_work_line(room))
    # 3c. The shop doors and windows picked for the openings (2026-12-14) and fitting the room's
    # doors and windows (2026-12-05), whatever the stage.
    lines.extend(_opening_product_lines(room, materials_map))
    lines.extend(_install_work_lines(room))

    # ------------------------------------------------------------------ #
    # 4. Furniture ("jihoz") — every distinct item the user has placed     #
    # ------------------------------------------------------------------ #
    furniture = _furniture_lines(room, catalog)
    lines.extend(furniture)
    lines.extend(_assembly_work_lines(room, catalog, furniture))
    # A towel rail the user picked from a shop (2026-11-15), and every other plumbing part (2026-12-14),
    # prices its line in place of the cheapest.
    plumbing_picks = {k: v for k, v in picked.items() if k in PLUMBING_PICKABLE_KEYS}
    lines.extend(_plumbing_lines(room, {**catalog, **plumbing_picks}))
    lines.extend(_owned_work_lines(room, catalog))
    # 4a. Heating radiators placed in the studio (part D, 2026-12-06), in any room.
    lines.extend(_radiator_lines(room, picked.get("radiator")))

    # ------------------------------------------------------------------ #
    # 4b. Light fixtures — the purchase price of each placed light. Separate #
    #     from the electrical line below, which only prices the wiring.    #
    # ------------------------------------------------------------------ #
    # The electrical products the user picked in the studio (2026-12-14) price their lines in
    # place of the cheapest: lights by type here, the cable and the wall devices below.
    elec_catalog = {**catalog, **{k: v for k, v in picked.items() if k in ELECTRICAL_PICKABLE_KEYS}}
    lines.extend(_light_lines(room, elec_catalog))
    lines.extend(_light_work_lines(room, catalog))
    # 4b'. A bathroom's extractor fan, with the electrics but not of the wiring plan.
    lines.extend(_fan_lines(room, catalog, norms_map))

    # ------------------------------------------------------------------ #
    # 5. Electrical — measured cable run when the room has a placed plan,  #
    #    otherwise actual point counts from state, otherwise a guess.      #
    # ------------------------------------------------------------------ #
    elec_line = _electrical_line(room, norms_map, wiring_meters, elec_catalog.get("kabel"))
    if elec_line is not None:
        lines.append(elec_line)
        # 5a. The electrician's chase for that cable and the laying of it, by the same metres and
        #     as approximate as the cable itself.
        for label, key in (("Ish: shtroba (elektr kabeli)", "electrics.work_chase_m_uzs"),
                           ("Ish: kabel yotqizish", "electrics.work_cable_m_uzs")):
            lines.append(_finish_work_line(label, elec_line.qty, "m", key, "elektr",
                                           is_approximate=elec_line.is_approximate, file="bathroom_extras"))
    # 5b. The devices on those points, and the work of fitting them.
    lines.extend(_electrical_device_lines(room, elec_catalog))

    lines = [ln for ln in lines if ln is not None]  # a work line with nothing to work
        # Totals — total_uzs is the FULL expected spend (exact + approximate).
    # Silently dropping approximate lines here used to understate the total
    # and (via app.services.delta) could zero out delta_savings_uzs whenever
    # the only difference between two stages was an approximately-priced
    # prep line with no matching Norm row.
    return recompute_totals(lines)
