"""Vent fan, lights, electrical devices, the cable run and the ceiling finish.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import math
from typing import TYPE_CHECKING

from app.services.owned_items import is_owned
from app.services.smeta.catalog_prices import (
    DEFAULT_LIGHT_TYPE,
    LIGHT_CATALOG_PRICES_UZS,
    LIGHT_FALLBACK_PRICE_UZS,
    LIGHT_TYPE_NAMES,
)
from app.services.smeta.constants import (
    APPROXIMATE_NORM_NOTE,
    ELEC_AVG_RUN_M,
    ELEC_CABLE_PRICE_UZS,
    ELEC_SLACK,
    FAN_CABLE_NOTE,
    FINISH_STAND_IN_NOTE,
    PAINT_FALLBACK_PRICE_PER_LITER_UZS,
    PRIMER_BAG_KG,
    PRIMER_BAG_PRICE_UZS,
    PRIMER_RATE_KG_M2,
    stage_index,
    STAGE_SHPAKLOVKA,
)
from app.services.smeta.models import ComputedLine
from app.services.smeta.helpers import (
    _design_state,
    _finish_work_line,
    _float,
    _is_bathroom,
    _make_line,
    _named,
    _price_per,
    _qty_text,
    _round2,
    _shop,
)
from app.services.smeta.furniture import furniture_catalog_key
from app.services.smeta.wall_prep import _primer_from_shop
from app.services.smeta.finishes import _paint_only_line, _PaintMaterialLike
from app.services.smeta.plumbing_parts import _piece_line

if TYPE_CHECKING:
    from app.models.material import Material
    from app.models.norm import Norm
    from app.models.room import Room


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
