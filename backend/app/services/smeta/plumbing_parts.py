"""Plumbing parts and works: rails, safety, heated floor, collectors, screens, sockets, chases,
removals, demolition, water heater, frame boxes, inlets and fixture parts.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import math
from typing import TYPE_CHECKING

from app.services.owned_items import explicit_finish_picked, is_owned, owned_status
from app.services.smeta.constants import ELEC_CABLE_PRICE_UZS, EXTRAS_NORM_NOTE, PROFILE_PRICE_PER_M_UZS
from app.services.smeta.models import ComputedLine
from app.services.smeta.helpers import (
    _design_state,
    _finish_work_line,
    _float,
    _floor_covering_area_m2,
    _is_bathroom,
    _is_kitchen,
    _make_line,
    _price_per,
    _round2,
    _shop,
)
from app.services.smeta.furniture import (
    FIXTURE_PART_LABELS,
    FIXTURE_PART_WORDS,
    FIXTURE_PARTS,
    _fixture_role,
    furniture_catalog_key,
    _OWN_MIXER,
    PLUMBING_NORM_WARNING,
    PLUMBING_RESERVE,
    PLUMBING_ROLES,
    _WALL_HUNG,
    _work_names,
)
from app.services.smeta.wall_prep import _bag_from_shop
from app.services.smeta.tiles import _GONE, _WET_FOOTPRINT_CM

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.room import Room


def plumbing_prices(catalog: dict, norms: dict) -> dict:
    """Every price the pipe money is made of, from one place (spec 2026-11-24 D): the estimate's pipe,
    fitting, collector and chase lines read it, and the studio gets it served, so what it shows for a
    pipe choice is what the estimate will say. A shop's per-metre pipe wins over the norm; the shop
    collector is None unless it is sold by the piece at a price."""
    pipes = {}
    for kind in ("water_20", "drain_50", "drain_110"):
        pipes[kind] = _price_per(catalog.get(f"pipe:{kind}"), "m") or int(norms["pipe_m_uzs"][kind])
    shop = catalog.get("kollektor")
    shop_uzs = int(shop.price_uzs) if shop is not None and str(getattr(shop, "unit", "")) == "dona" and int(shop.price_uzs) > 0 else None
    c = norms["collector"]
    return {
        "reserve": PLUMBING_RESERVE,
        "pipe_m_uzs": pipes,
        "fitting_uzs": {k: int(v) for k, v in norms["fitting_uzs"].items()},
        "collector": {"shop_uzs": shop_uzs, "base_uzs": int(c["base_uzs"]), "outlet_uzs": int(c["outlet_uzs"]), "work_uzs": int(c["work_uzs"])},
        "chase_m_uzs": {k: int(norms["work_chase_m_uzs"][k]) for k in ("water_20", "drain_50")},
    }


def _rail_lines(label: str, rails: list[dict], shop: "Material | None", by_size: dict) -> list[ComputedLine]:
    """The rails themselves (2026-11-15): a shop product (the user's pick, else the cheapest tagged)
    prices them all in one line, whatever their size; with none, one line per size at its norm."""
    from app.services.towel_rail import RAIL_SIZES, rail_size

    if shop is not None and str(getattr(shop, "unit", "")) == "dona" and int(shop.price_uzs) > 0:
        return [_piece_line(label, shop, 0, "santexnika", qty=len(rails))]
    counts: dict[str, int] = {}
    for r in rails:
        counts[rail_size(r)] = counts.get(rail_size(r), 0) + 1
    return [
        _piece_line("{} ({}×{})".format(label, *(int(v) // 10 for v in size.split("x"))), None, int(by_size[size]), "santexnika", qty=counts[size])
        for size in RAIL_SIZES if size in counts
    ]


def _electric_rail_lines(rails: list[dict], catalog: dict) -> list[ComputedLine]:
    """The electric towel rails (2026-11-14): the rails (the user's pick or a shop's under
    "sochiq_quritgich_el", else each size's norm, 2026-11-15), a moisture-proof IP44 socket for it ("rozetka_ip44"), a short cable to the nearest
    socket circuit (the shop's "kabel" per metre, else the default price) and the work."""
    from app.services.bathroom_extras import load_bathroom_extras_norms

    e = load_bathroom_extras_norms()
    n = len(rails)
    cable = catalog.get("kabel")
    shop_price = _price_per(cable, "m")
    per_m = shop_price or ELEC_CABLE_PRICE_UZS
    metres = n * int(e["el_rail_cable_m"])
    work = int(e["work_el_towel_rail_uzs"])
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    return [
        *_rail_lines("Elektr sochiq quritgich", rails, catalog.get("sochiq_quritgich_el"), e["el_towel_rail_uzs_by_size"]),
        _piece_line("Namga chidamli rozetka (IP44)", catalog.get("rozetka_ip44"), int(e["socket_ip44_uzs"]), "santexnika", qty=n),
        _make_line(label="Elektr kabel (sochiq quritgich)", formula=f"{metres} m × {fmt(per_m)} so'm", qty=metres, unit="m",
                   price_uzs=per_m, category="santexnika", is_approximate=True, **(_shop(cable) if shop_price else {})),
        _make_line(label="Ish: elektr sochiq quritgichni o'rnatish", formula=f"{n} dona × {fmt(work)} so'm", qty=n, unit="dona",
                   price_uzs=work, category="santexnika"),
    ]


def _safety_lines(bathroom: bool, roles: dict[str, int], catalog: dict, norms: dict, kitchen: bool = False) -> list[ComputedLine]:
    """What every plumbing renovation has but the estimate lacked (2026-11-16), in a room with plumbing
    points: an RCD for the wet zone, the pressure test of the pipes before they are closed up, and
    sanitary silicone (a tube per two fixtures, at least one); in a bathroom also the equipotential
    bonding (box, cable, work) and a tile-in revision hatch for the riser shaft."""
    n = norms["safety"]
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    out = [_piece_line("UZO (difavtomat 30 mA)", catalog.get("uzo"), int(n["uzo_uzs"]), "santexnika")]
    if bathroom:
        kit, bond = int(n["bonding_kit_uzs"]), int(n["work_bonding_uzs"])
        out += [
            _make_line(label="Potensiallarni tenglash qutisi (KUP) va kabel", formula=f"1 komplekt × {fmt(kit)} so'm", qty=1, unit="komplekt",
                       price_uzs=kit, category="santexnika", is_approximate=True, warning=EXTRAS_NORM_NOTE),
            _make_line(label="Ish: potensiallarni tenglash", formula=f"1 komplekt × {fmt(bond)} so'm", qty=1, unit="komplekt",
                       price_uzs=bond, category="santexnika"),
        ]
    test = int(n["work_pressure_test_uzs"])
    out.append(_make_line(label="Ish: quvurlarni bosim bilan sinash (opressovka)", formula=f"1 komplekt × {fmt(test)} so'm", qty=1,
                          unit="komplekt", price_uzs=test, category="santexnika"))
    if bathroom:
        hatch_work = int(n["work_hatch_uzs"])
        out += [
            _piece_line("Revizion lyuk (plitka ostiga)", catalog.get("lyuk"), int(n["hatch_uzs"]), "santexnika"),
            _make_line(label="Ish: revizion lyuk o'rnatish", formula=f"1 dona × {fmt(hatch_work)} so'm", qty=1, unit="dona",
                       price_uzs=hatch_work, category="santexnika"),
        ]
    parts = [(role, roles[role]) for role in ("bathtub", "shower", "sink", "toilet", "bidet") if roles.get(role)]
    fixtures = sum(c for _, c in parts)
    per = int(n["fixtures_per_silicone"])
    tubes = max(1, math.ceil(fixtures / per))
    why = (" + ".join(f"{c} {_work_names(kitchen)[r]}" for r, c in parts) + f" = {fixtures} ÷ {per} →") if parts else None
    line = _piece_line("Sanitariya silikoni", catalog.get("silikon"), int(n["silicone_uzs"]), "santexnika", qty=tubes, why=why)
    if why:
        line.formula = line.formula.replace(f"{why} = ", f"{why} ", 1)
    out.append(line)
    return out


# What stands on the floor for good, so no heating mat goes under it (2026-11-18): plumbing on the
# floor and the furniture with no legs. A sink hangs on the wall; a chair or table stands on legs.
_FIXED_ON_FLOOR = ("bathtub", "shower", "toilet", "bidet", "wardrobe", "shelf", "tv_unit")


def _fixed_footprint_m2(room: "Room", catalog: dict, default_cm: dict[str, tuple[float, float]]) -> float:
    """The floor under the pieces in _FIXED_ON_FLOOR: each one's shop footprint (× its scale), a usual
    one of its kind when it has none; a piece of furniture with no footprint takes nothing."""
    from app.services.ai_designer import infer_role

    usual = {**_WET_FOOTPRINT_CM, **default_cm}
    total = 0.0
    for item in (room.state or {}).get("furniture") or []:
        fid = item.get("furniture_id") if isinstance(item, dict) and owned_status(item) not in _GONE else None
        if not fid:
            continue
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        name = (getattr(row, "name_uz", None) if row is not None else None) or item.get("name") or fid
        role = infer_role(getattr(row, "category", None) if row is not None else None, str(name))
        if role not in _FIXED_ON_FLOOR:
            continue
        w_cm, d_cm = usual.get(role, (0, 0))
        w = _float(getattr(row, "footprint_w", None)) or w_cm
        d = _float(getattr(row, "footprint_d", None)) or d_cm
        k = _float(item.get("scaleOverride")) or 1
        total += w / 100 * k * d / 100 * k
    return total


def _heated_floor_lines(room: "Room", catalog: dict, floor_already_done: bool = False) -> list[ComputedLine]:
    """An electric heated floor (2026-11-18), when the user ticked it, in a bathroom or a kitchen whose
    floor is still to be laid: a mat on the free floor (the floor less what stands on it for good),
    the whole mats it comes in at most that size; its thermostat, the sensor's conduit, a breaker,
    the cable to the panel and the work. Nothing when the free floor is under the smallest mat."""
    from app.services.bathroom_extras import load_bathroom_extras_norms

    if _design_state(room).get("heatedFloor") is not True:
        return []
    if not (_is_bathroom(room) or _is_kitchen(room)) or floor_already_done:
        return []
    n = load_bathroom_extras_norms()["heated_floor"]
    floor = _floor_covering_area_m2(room)
    usual = {r: (float(n[f"{r}_w_cm"]), float(n[f"{r}_d_cm"])) for r in ("toilet", "bidet")}
    taken = _fixed_footprint_m2(room, catalog, usual)
    free = max(0.0, floor - taken)
    step = float(n["mat_step_m2"])
    mat_m2 = round(math.floor(free / step + 1e-9) * step, 2)
    if mat_m2 < float(n["mat_min_m2"]):
        return []
    fmt = lambda v: f"{int(v):,}".replace(",", " ")  # noqa: E731
    text = f"{floor:.2f} m² − {taken:.2f} m² (jihozlar ostida) = {free:.2f} m² → {mat_m2:g} m²" if taken > 0 \
        else f"{floor:.2f} m² → {mat_m2:g} m²"
    shop = catalog.get("issiq_pol")
    shop_price = _price_per(shop, "m2")
    cable = catalog.get("kabel")
    cable_price = _price_per(cable, "m")
    per_m = cable_price or ELEC_CABLE_PRICE_UZS
    metres = int(n["cable_m"])
    kit, breaker = int(n["kit_uzs"]), int(n["breaker_uzs"])
    work_mat, work_thermo = int(n["work_mat_m2_uzs"]), int(n["work_thermostat_uzs"])
    cat = "issiq_pol"
    return [
        _make_line(label=f"Issiq pol mati (elektr): {shop.name_uz}" if shop_price else "Issiq pol mati (elektr)",
                   formula=text, qty=mat_m2, unit="m²", price_uzs=shop_price or int(n["mat_m2_uzs"]), category=cat,
                   is_approximate=not shop_price, warning=None if shop_price else EXTRAS_NORM_NOTE, **(_shop(shop) if shop_price else {})),
        _piece_line("Issiq pol termoregulyatori", catalog.get("termoregulyator"), int(n["thermostat_uzs"]), cat),
        _make_line(label="Gofra quvur va datchik (issiq pol)", formula=f"1 komplekt × {fmt(kit)} so'm", qty=1, unit="komplekt",
                   price_uzs=kit, category=cat, is_approximate=True, warning=EXTRAS_NORM_NOTE),
        _make_line(label="Avtomat 16 A (issiq pol)", formula=f"1 dona × {fmt(breaker)} so'm", qty=1, unit="dona",
                   price_uzs=breaker, category=cat, is_approximate=True, warning=EXTRAS_NORM_NOTE),
        _make_line(label="Elektr kabel (issiq pol)", formula=f"{metres} m × {fmt(per_m)} so'm", qty=metres, unit="m",
                   price_uzs=per_m, category=cat, is_approximate=True, **(_shop(cable) if cable_price else {})),
        _make_line(label="Ish: issiq pol matini yotqizish", formula=f"{mat_m2:g} m² × {fmt(work_mat)} so'm", qty=mat_m2, unit="m²",
                   price_uzs=work_mat, category=cat),
        _make_line(label="Ish: termoregulyatorni o'rnatish", formula=f"1 dona × {fmt(work_thermo)} so'm", qty=1, unit="dona",
                   price_uzs=work_thermo, category=cat),
    ]


def _collector_lines(collectors: dict, catalog: dict, norms: dict) -> list[ComputedLine]:
    """The collector scheme's collectors (2026-11-18): one per water kind, its body and an outlet (with its
    valve) per point it feeds, or a shop's tagged collector; and the work of fitting each."""
    n = plumbing_prices(catalog, norms)["collector"]
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    out: list[ComputedLine] = []
    shop = catalog.get("kollektor")  # for the label and the shop's fields; the price is n["shop_uzs"]
    priced = n["shop_uzs"] is not None
    for kind, word in (("cold", "sovuq"), ("hot", "issiq")):
        outlets = int(collectors.get(kind) or 0)
        if not outlets:
            continue
        label = f"Kollektor ({word} suv)"
        if priced:
            out.append(_make_line(label=f"{label}: {shop.name_uz}", formula=f"1 dona × {fmt(n['shop_uzs'])} so'm ({outlets} chiqish kerak)",
                                  qty=1, unit="dona", price_uzs=n["shop_uzs"], category="santexnika", **_shop(shop)))
            continue
        base, each = n["base_uzs"], n["outlet_uzs"]
        price = base + outlets * each
        out.append(_make_line(label=label, formula=f"{fmt(base)} so'm + {outlets} chiqish × {fmt(each)} so'm = {fmt(price)} so'm",
                              qty=1, unit="dona", price_uzs=price, category="santexnika", is_approximate=True, warning=PLUMBING_NORM_WARNING))
    if out:
        work = n["work_uzs"]
        out.append(_make_line(label="Ish: kollektorni yig'ish", formula=f"{len(out)} dona × {fmt(work)} so'm", qty=len(out), unit="dona",
                              price_uzs=work, category="santexnika"))
    return out


def _screen_lines(ds: dict, baths: int, showers: int, catalog: dict) -> list[ComputedLine]:
    """A bath's and a shower's screen (2026-11-18), the user's pick: an 80 cm glass panel on each bath, a
    glass wall on each shower that is not a cabin or a panel (``showers`` counts only those), or a curtain
    with its rod on each, with their fitting. Nothing unless picked, or with no such fixture."""
    from app.services.bathroom_extras import load_bathroom_extras_norms

    n = load_bathroom_extras_norms()["screens"]
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    bath, shower = ds.get("bathScreen"), ds.get("showerScreen")
    out: list[ComputedLine] = []
    for pick, count, label, key, price, work_label, work in (
        (bath, baths, "Vanna shtorkasi (shisha)", "shtorka_vanna", "bath_glass_uzs", "Ish: vanna shtorkasini o'rnatish", "work_bath_glass_uzs"),
        (shower, showers, "Dush to'sig'i (shisha)", "dush_shisha", "shower_glass_uzs", "Ish: dush shishasini o'rnatish", "work_shower_glass_uzs"),
    ):
        if pick == "glass" and count:
            w = int(n[work])
            out += [_piece_line(label, catalog.get(key), int(n[price]), "santexnika", qty=count),
                    _make_line(label=work_label, formula=f"{count} dona × {fmt(w)} so'm", qty=count, unit="dona", price_uzs=w, category="santexnika")]
    parts = [(c, word) for pick, c, word in ((bath, baths, "vanna"), (shower, showers, "dush")) if pick == "curtain" and c]
    if parts:
        total = sum(c for c, _ in parts)
        why = " + ".join(f"{c} {word}" for c, word in parts) + f" = {total}" if len(parts) > 1 else None
        line = _piece_line("Parda va tayoqcha (vanna, dush)", catalog.get("parda_hammom"), int(n["curtain_uzs"]), "santexnika", qty=total, why=why)
        if why:
            line.formula = line.formula.replace(f"{why} = {total} dona", f"{why} dona", 1)
        w = int(n["work_curtain_uzs"])
        out += [line, _make_line(label="Ish: parda tayoqchasini o'rnatish", formula=f"{total} dona × {fmt(w)} so'm", qty=total, unit="dona",
                                 price_uzs=w, category="santexnika")]
    return out


_SOCKET_LABELS = {
    "kir": ("Kir yuvish mashinasi rozetkasi (IP44)", "Elektr kabel (kir yuvish mashinasi)", "Ish: kir yuvish mashinasi rozetkasini o'rnatish"),
    "idish": ("Idish yuvish mashinasi rozetkasi (IP44)", "Elektr kabel (idish yuvish mashinasi)", "Ish: idish yuvish mashinasi rozetkasini o'rnatish"),
}


def _washer_socket_lines(n: int, catalog: dict, machine: str = "kir") -> list[ComputedLine]:
    """``n`` washing machines' sockets (2026-11-14): a moisture-proof IP44 socket each (a shop's under
    "rozetka_ip44", else the norm), a short cable to the nearest socket circuit (the shop's "kabel" per
    metre, else the default price) and the work. Always with the machine: no switch."""
    from app.services.bathroom_extras import load_bathroom_extras_norms

    e = load_bathroom_extras_norms()
    cable = catalog.get("kabel")
    shop_price = _price_per(cable, "m")
    per_m = shop_price or ELEC_CABLE_PRICE_UZS
    metres = n * int(e["washer_cable_m"])
    work = int(e["work_washer_socket_uzs"])
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    socket, cable_label, work_label = _SOCKET_LABELS[machine]  # a dishwasher's (2026-11-16) by the same norms
    return [
        _piece_line(socket, catalog.get("rozetka_ip44"), int(e["socket_ip44_uzs"]),
                    "santexnika", qty=n, why=f"{n} mashina"),
        _make_line(label=cable_label, formula=f"{metres} m × {fmt(per_m)} so'm", qty=metres, unit="m",
                   price_uzs=per_m, category="santexnika", is_approximate=True, **(_shop(cable) if shop_price else {})),
        _make_line(label=work_label, formula=f"{n} dona × {fmt(work)} so'm", qty=n,
                   unit="dona", price_uzs=work, category="santexnika"),
    ]


def _shower_zones(state: dict, catalog: dict, names: dict[str, str]) -> list[tuple[float, float]]:
    """Each placed shower's zone (w, d) in metres, as the studio's lib/floorDrain showerZones."""
    from app.services.floor_drain import shower_zone_size

    out = []
    for item in state.get("furniture") or []:
        fid = item.get("furniture_id") if isinstance(item, dict) and not is_owned(item) else None
        if not fid:
            continue
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        if _fixture_role(fid, row, names) != "shower":
            continue
        out.append(shower_zone_size(getattr(row, "footprint_w", None), getattr(row, "footprint_d", None), item.get("scaleOverride")))
    return out


def _shower_slope_lines(zones: list[tuple[float, float]], catalog: dict, norms: dict) -> list[ComputedLine]:
    """Sloping each tray-less shower's zone to its floor drain (2026-11-14): the screed mix by the
    bag (a shop's under "styajka", else the norm) and the work by the m²."""
    from app.services.floor_drain import shower_zones_area_m2

    if not zones:
        return []
    n = norms["floor_slope"]
    area = shower_zones_area_m2(zones)
    kg = area * float(n["mix_kg_m2"])
    shop = catalog.get("styajka")
    # The shop's own bag size when it says one (2026-12-14), else a piece priced at the norm's bag.
    bag = _bag_from_shop(shop)
    bag_kg = bag[0] if bag else float(n["bag_kg"])
    bags = max(1, math.ceil(round(kg / bag_kg, 6)))
    priced = shop is not None and (bag is not None or str(getattr(shop, "unit", "")) == "dona") and int(shop.price_uzs) > 0
    bag_price = int(shop.price_uzs) if priced else int(n["bag_uzs"])
    work = int(n["work_m2_uzs"])
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    sides = (f"{zones[0][0]:.2f} m × {zones[0][1]:.2f} m" if len(zones) == 1
             else " + ".join(f"{w * d:.2f}" for w, d in zones))
    return [
        _make_line(
            label="Qiyalik styajkasi aralashmasi: " + shop.name_uz if priced else "Qiyalik styajkasi aralashmasi",
            formula=f"{area:.2f} m² × {n['mix_kg_m2']:g} kg = {kg:.1f} kg ÷ {bag_kg:g} kg → {bags} qop",
            qty=bags, unit="qop", price_uzs=bag_price, category="santexnika",
            is_approximate=not priced, warning=None if priced else EXTRAS_NORM_NOTE, **(_shop(shop) if priced else {}),
        ),
        _make_line(
            label="Ish: dush zonasini trapga qiyalatish",
            formula=f"{sides} = {area:.2f} m² × {fmt(work)} so'm",
            qty=area, unit="m²", price_uzs=work, category="santexnika",
        ),
    ]


def _piece_line(label: str, shop: "Material | None", norm_uzs: int, category: str, qty: int = 1, why: str | None = None) -> ComputedLine:
    """Something bought by the piece: the shop's tagged product (sold by the piece), else the norm
    price, marked approximate. ``why`` opens the formula with what the count is made of."""
    priced = shop is not None and str(getattr(shop, "unit", "")) == "dona" and int(shop.price_uzs) > 0
    price = int(shop.price_uzs) if priced else int(norm_uzs)
    return _make_line(
        label=f"{label}: {shop.name_uz}" if priced else label,
        formula=(f"{why} = " if why else "") + f"{qty} dona × {price:,} so'm".replace(",", " "),
        qty=qty, unit="dona", price_uzs=price, category=category,
        is_approximate=not priced, warning=None if priced else EXTRAS_NORM_NOTE,
        **(_shop(shop) if priced else {}),
    )


def _chase_lines(pipes: dict, norms: dict, water_trunk_in_floor: bool = False) -> list[ComputedLine]:
    """Chasing the walls for the new pipes (2026-11-13), when they run in the wall (``pipesInWall``,
    on unless exactly false): the water trunk and its branches, and the Ø50 drain's branches. The
    drain trunk and the Ø110 way run in the floor. Making the chase good again is in the price.
    A water trunk in the floor (``water_trunk_in_floor``) is not chased: only the branches are."""
    price = plumbing_prices({}, norms)["chase_m_uzs"]
    water, drain = pipes["water_20"], pipes["drain_50"]
    out: list[ComputedLine] = []
    w_mm = water["branchMm"] if water_trunk_in_floor else water["trunkMm"] + water["branchMm"]
    if w_mm > 0:
        p = int(price["water_20"])
        formula = (f"Tik bo'laklar {w_mm / 1000:.2f} m × {p:,} so'm" if water_trunk_in_floor else
                   f"Magistral {water['trunkMm'] / 1000:.2f} m + tik bo'laklar {water['branchMm'] / 1000:.2f} m"
                   f" = {w_mm / 1000:.2f} m × {p:,} so'm")
        out.append(_make_line(
            label="Ish: shtroba (suv quvuri)",
            formula=formula.replace(",", " "),
            qty=_round2(w_mm / 1000), unit="m", price_uzs=p, category="santexnika",
        ))
    if drain["branchMm"] > 0:
        p = int(price["drain_50"])
        out.append(_make_line(
            label="Ish: shtroba (kanalizatsiya Ø50)",
            formula=f"Tik bo'laklar {drain['branchMm'] / 1000:.2f} m × {p:,} so'm".replace(",", " "),
            qty=_round2(drain["branchMm"] / 1000), unit="m", price_uzs=p, category="santexnika",
        ))
    return out


def _owned_plumbing_removals(room: "Room", catalog: dict) -> dict[str, int]:
    """{role: count} of the room's own plumbing fixtures (a scan's) that are replaced or removed: the
    furniture entries with a plumbing role, and the kitchen sinks among the washers (role "sink")."""
    from app.services.washer import is_kitchen_sink

    state: dict = room.state or {}
    out: dict[str, int] = {}
    for item in state.get("furniture") or []:
        if owned_status(item) not in ("replaced", "removed") or not item.get("furniture_id"):
            continue
        fid = item["furniture_id"]
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        role = _fixture_role(fid, row, {fid: str(item["name"])} if item.get("name") else {})
        if role is not None:
            out[role] = out.get(role, 0) + 1
    for m in state.get("washers") or []:
        if owned_status(m) in ("replaced", "removed") and is_kitchen_sink(m):
            out["sink"] = out.get("sink", 0) + 1
    return out


def _owned_fixture_removal_lines(roles: dict[str, int], norms: dict, kitchen: bool) -> list[ComputedLine]:
    """«Ish: eski unitazni olib chiqib tashlash»: one line per role, at the fixture-demolition norm."""
    out = []
    for role in PLUMBING_ROLES:
        if not roles.get(role):
            continue
        price = int(norms["work_demolition_fixture_uzs"][role])
        out.append(_make_line(
            label=f"Ish: eski {_work_names(kitchen)[role]}ni olib chiqib tashlash",
            formula=f"{roles[role]} dona × {price:,} so'm".replace(",", " "),
            qty=roles[role], unit="dona", price_uzs=price, category="santexnika",
        ))
    return out


def _owned_work_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """Work on what the room already held (room scan): carrying out the pieces that are replaced or
    removed (plumbing fixtures are priced in _plumbing_lines instead), and moving out and back the
    pieces that stay, once per room, when the user explicitly picked a finish."""
    catalog = catalog or {}
    state: dict = room.state or {}
    removal: dict[str, int] = {}
    staying = 0
    for item in state.get("furniture") or []:
        status = owned_status(item)
        if status is None or not item.get("furniture_id"):
            continue
        fid = item["furniture_id"]
        row = catalog.get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        if _fixture_role(fid, row, {fid: str(item["name"])} if item.get("name") else {}) is not None:
            continue  # a plumbing fixture: its own rules
        if status == "stays":
            staying += 1
            continue
        label = (getattr(row, "name_uz", None) if row is not None else None) or item.get("name") or fid
        removal[str(label)] = removal.get(str(label), 0) + 1
    from app.services.washer import is_dishwasher, is_kitchen_sink

    for m in state.get("washers") or []:
        if owned_status(m) in ("replaced", "removed") and not is_kitchen_sink(m):
            label = "Idish yuvish mashinasi" if is_dishwasher(m) else "Kir yuvish mashinasi"
            removal[label] = removal.get(label, 0) + 1
    lines: list[ComputedLine | None] = [
        _finish_work_line(f"Ish: olib chiqib tashlash — {label}", n, "dona", "work_remove_item_uzs", "demontaj", file="extra_works")
        for label, n in removal.items()
    ]
    if staying and explicit_finish_picked(room):
        lines.append(_finish_work_line("Ish: mebelni chiqarish va qaytarish", staying, "dona",
                                       "work_move_furniture_uzs", "demontaj", file="extra_works"))
    return [ln for ln in lines if ln is not None]


def _demolition_lines(roles: dict[str, int], norms: dict, kitchen: bool = False) -> list[ComputedLine]:
    """Taking the old plumbing out (2026-11-13), when the user switched it on (``plumbingDemolition``
    exactly true): as many old fixtures as the room has new ones, each at its kind's price, and the
    old pipes once."""
    prices = norms["work_demolition_fixture_uzs"]
    parts = [(role, roles[role], int(prices[role])) for role in ("bathtub", "shower", "sink", "toilet", "bidet") if roles.get(role)]
    total = sum(n * p for _, n, p in parts)
    pipes = int(norms["work_demolition_pipes_uzs"])
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    return [
        _make_line(
            label="Ish: eski santexnikani demontaj qilish",
            formula=" + ".join(f"{n} {_work_names(kitchen)[r]} × {fmt(p)}" for r, n, p in parts) + f" = {fmt(total)} so'm",
            qty=1, unit="komplekt", price_uzs=total, category="santexnika",
        ),
        _make_line(
            label="Ish: eski quvurlarni demontaj qilish", formula=f"1 komplekt × {fmt(pipes)} so'm",
            qty=1, unit="komplekt", price_uzs=pipes, category="santexnika",
        ),
    ]


def _water_heater_lines(catalog: dict, norms: dict) -> list[ComputedLine]:
    """A water heater (2026-11-13), when the user switched it on (``waterHeater`` exactly true): the
    heater (a shop's under "boyler", else the norm), its connection kit (a safety valve and two hoses),
    a cable to the nearest socket circuit, and the work. It stands by the riser: the pipes are as before."""
    n = norms["water_heater"]
    cable = catalog.get("kabel")
    shop_price = _price_per(cable, "m")
    per_m = shop_price or ELEC_CABLE_PRICE_UZS
    metres = int(n["cable_m"])
    kit, work = int(n["kit_uzs"]), int(n["work_uzs"])
    fmt = lambda v: f"{v:,}".replace(",", " ")  # noqa: E731
    return [
        _piece_line("Suv isitgich (boyler)", catalog.get("boyler"), int(n["heater_uzs"]), "santexnika"),
        _make_line(label="Boyler ulash to'plami", formula=f"1 komplekt × {fmt(kit)} so'm", qty=1, unit="komplekt",
                   price_uzs=kit, category="santexnika", is_approximate=True, warning=EXTRAS_NORM_NOTE),
        _make_line(label="Elektr kabel (boyler)", formula=f"{metres} m × {fmt(per_m)} so'm", qty=metres, unit="m",
                   price_uzs=per_m, category="santexnika", is_approximate=True, **(_shop(cable) if shop_price else {})),
        _make_line(label="Ish: boyler o'rnatish", formula=f"1 dona × {fmt(work)} so'm", qty=1, unit="dona",
                   price_uzs=work, category="santexnika"),
    ]


def _frame_box_lines(frames: int, catalog: dict, norms: dict) -> list[ComputedLine]:
    """The drywall box closing in each wall-hung toilet's frame (2026-11-14): one moisture-resistant
    sheet (a shop's under "gipsokarton_nam", else the norm), its profile (the shop's "profil" by the
    metre, else the ceiling's profile price) and the work. A frame is never left open: no switch."""
    n = norms["frame_box"]
    why = f"{frames} unitaz"
    metres = frames * int(n["profile_m"])
    profile = catalog.get("profil")
    per_m = _price_per(profile, "m")
    work = int(n["work_uzs"])
    return [
        _piece_line("Namga chidamli gipsokarton (quti)", catalog.get("gipsokarton_nam"), int(norms["part_uzs"]["gipsokarton_nam"]),
                    "santexnika", frames, why),
        _make_line(
            label=f"Quti profili (karkas): {profile.name_uz}" if per_m else "Quti profili (karkas)",
            formula=f"{why} × {int(n['profile_m'])} m = {metres} m", qty=metres, unit="m",
            price_uzs=per_m or PROFILE_PRICE_PER_M_UZS, category="santexnika",
            is_approximate=not per_m, warning=None if per_m else EXTRAS_NORM_NOTE, **(_shop(profile) if per_m else {}),
        ),
        _make_line(
            label="Ish: gipsokarton quti yig'ish",
            formula=f"{why} = {frames} dona × {work:,} so'm".replace(",", " "),
            qty=frames, unit="dona", price_uzs=work, category="santexnika",
        ),
    ]


WATER_INLET_PARTS = (
    ("hisoblagich_suv", "Suv hisoblagichi"), ("filtr_suv", "Dag'al filtr"),
    ("reduktor", "Bosim reduktori"), ("klapan_teskari", "Teskari klapan"),
)


def _water_inlet_lines(inlets: int, catalog: dict, norms: dict) -> list[ComputedLine]:
    """The water inlet unit (2026-11-14), when the user switched it on (``waterInlet`` exactly true):
    on each of ``inlets`` incoming lines a meter, a coarse filter, a pressure reducer and a check
    valve (a shop's under the part's key, else the norm), and the work of putting it together. The
    shut-off valve is already the scheme's "Sharli kran Ø20"."""
    why = f"{inlets} liniya"
    out = [_piece_line(label, catalog.get(key), int(norms["part_uzs"][key]), "santexnika", inlets, why)
           for key, label in WATER_INLET_PARTS]
    price = int(norms["work_water_inlet_uzs"])
    out.append(_make_line(
        label="Ish: suv kirish uzelini yig'ish",
        formula=f"{why} = {inlets} dona × {price:,} so'm".replace(",", " "),
        qty=inlets, unit="dona", price_uzs=price, category="santexnika",
    ))
    return out


def _part_kind(role: str, name: str, kitchen: bool) -> str:
    """The FIXTURE_PARTS entry a fixture of ``role`` named ``name`` takes."""
    if role == "sink" and kitchen:
        return "kitchen_sink"
    if role == "shower" and _OWN_MIXER.search(name):
        return "shower_own_mixer"
    if role == "toilet" and _WALL_HUNG.search(name):
        return "toilet_wall_hung"
    return role


def _fixture_part_lines(part_kinds: dict[str, int], catalog: dict, norms: dict, floor_drain: bool = False) -> list[ComputedLine]:
    """Each fixture's own mixer, trap and hoses (2026-11-13), one line per part, by the piece: a shop
    product tagged with the part's key, else the norm (approximate). A part none needs is not listed."""
    need: dict[str, int] = {}
    why: dict[str, dict[str, int]] = {}
    for kind in FIXTURE_PARTS:  # in this order, so a formula reads the same however the room was built
        n = part_kinds.get(kind, 0)
        if not n:
            continue
        for key, per in FIXTURE_PARTS[kind]:
            need[key] = need.get(key, 0) + per * n
            words = why.setdefault(key, {})
            word = FIXTURE_PART_WORDS[kind]
            words[word] = words.get(word, 0) + n
    if floor_drain and need.get("sifon_dush"):
        # A shower with no tray (spec 2026-11-13): it drains through the floor, not a tray's trap.
        need["trap_pol"] = need.pop("sifon_dush")
        why["trap_pol"] = why.pop("sifon_dush")
    return [
        _piece_line(FIXTURE_PART_LABELS[key], catalog.get(key), int(norms["part_uzs"][key]), "santexnika",
                    qty=need[key], why=" + ".join(f"{n} {w}" for w, n in why[key].items()))
        for key in FIXTURE_PART_LABELS if need.get(key)
    ]
