"""Plumbing: fixture roles, pipe geometry and the plumbing line items.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

from typing import TYPE_CHECKING

from app.services.owned_items import is_owned, scan_reviewed
from app.services.smeta.catalog_prices import FURNITURE_CATALOG_PRICES_UZS, furniture_fallback_price
from app.services.smeta.models import ComputedLine
from app.services.smeta.helpers import (
    _design_state,
    _float,
    _is_bathroom,
    _is_kitchen,
    _make_line,
    _plumbing_geometry,
    _price_per,
    _round2,
    _shop,
    _source,
)
from app.services.smeta.furniture import (
    _BATH_OWN_GLASS,
    FIXTURE_PARTS,
    _fixture_role,
    furniture_catalog_key,
    _OWN_GLASS,
    PIPE_LABELS,
    PLUMBING_NORM_WARNING,
    PLUMBING_RESERVE,
    PLUMBING_ROLES,
    _work_names,
)
from app.services.smeta.plumbing_parts import (
    _chase_lines,
    _collector_lines,
    _demolition_lines,
    _electric_rail_lines,
    _fixture_part_lines,
    _frame_box_lines,
    _owned_fixture_removal_lines,
    _owned_plumbing_removals,
    _part_kind,
    _piece_line,
    plumbing_prices,
    _rail_lines,
    _safety_lines,
    _screen_lines,
    _shower_slope_lines,
    _shower_zones,
    _washer_socket_lines,
    _water_heater_lines,
    _water_inlet_lines,
)

if TYPE_CHECKING:
    from app.models.room import Room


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
        approx = price is None or getattr(row, "price_estimated", False) is True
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
