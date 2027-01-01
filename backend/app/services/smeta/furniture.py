"""Furniture, kitchen set and assembly-work lines.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

from app.services.owned_items import is_owned
from app.services.smeta.catalog_prices import (
    FURNITURE_CATALOG_PRICES_UZS,
    furniture_fallback_price,
    _furniture_role,
)
from app.services.smeta.models import ComputedLine
from app.services.smeta.helpers import _finish_work_line, _float, _make_line, _source

if TYPE_CHECKING:
    from app.models.room import Room
    from app.services.made_furniture import MadePiece


def furniture_catalog_key(furniture_id: str) -> str:
    """The ``catalog`` key of the shop Furniture row whose id is *furniture_id* (see
    app.services.estimate_catalog.load_furniture_catalog)."""
    return f"furniture:{furniture_id}"


def made_catalog_key(furniture_id: str) -> str:
    """The ``catalog`` key of the piece built in /mebel whose id is *furniture_id* (see
    app.services.estimate_catalog.load_made_furniture)."""
    return f"made:{furniture_id}"


MADE_PRICE_PARTIAL = "Narx to'liq emas: mebel loyihasida ba'zi narxlar kiritilmagan."
MADE_PRICE_MISSING = "Narx kiritilmagan: mebel loyihasida narxlarni kiriting."


class _RoomWithoutMade:
    """A room read without its made pieces. Not a copy: a copied ORM row shares the original's change
    tracking, so a new ``state`` on it would be saved over the room's own."""

    __slots__ = ("_room", "_state")

    def __init__(self, room: Any, state: dict) -> None:
        self._room = room
        self._state = state

    @property
    def state(self) -> dict:
        return self._state

    def __getattr__(self, name: str) -> Any:
        return getattr(self._room, name)


def _made_line(piece: "MadePiece", qty: int) -> ComputedLine:
    price = piece.price_uzs or 0
    warning = None if price and not piece.price_incomplete else MADE_PRICE_PARTIAL if price else MADE_PRICE_MISSING
    return _make_line(
        label=f"Jihoz: {piece.name}", formula=f"{qty} dona × {price:,} so'm".replace(",", " "),
        qty=qty, unit="dona", price_uzs=price, category="jihoz",
        is_approximate=warning is not None, warning=warning,
    )


def split_made_furniture(room: "Room", catalog: "dict | None") -> tuple[Any, list[ComputedLine]]:
    """The room without the pieces built in /mebel, and one line per such piece, named and priced from
    its row. Every other rule reads a piece's name: a cabinet called "Moyka osti" would be a sink, and
    a wardrobe would be charged for an assembly its price already holds. A room without one is
    returned as it is; an emptied piece has no line."""
    placed = (room.state or {}).get("furniture") or []
    rest: list = []
    counts: dict[str, int] = {}
    for item in placed if catalog else []:
        key = made_catalog_key(item.get("furniture_id")) if isinstance(item, dict) else None
        if key in catalog and not is_owned(item):
            counts[key] = counts.get(key, 0) + 1
        else:
            rest.append(item)
    if not counts:
        return room, []
    lines = [_made_line(catalog[key], qty) for key, qty in sorted(counts.items()) if not catalog[key].is_empty]
    return _RoomWithoutMade(room, {**room.state, "furniture": rest}), lines


PLUMBING_ROLES = ("bathtub", "sink", "toilet", "shower", "bidet")
# "Ish: <fixture> o'rnatish": the fixture's plain Uzbek name.
FIXTURE_WORK_NAMES = {"bathtub": "vanna", "sink": "rakovina", "toilet": "unitaz", "shower": "dush", "bidet": "bide"}


def _work_names(kitchen: bool) -> dict[str, str]:
    """The fixtures' plain names; a kitchen's sink is a "moyka", not a basin (kitchen re-check 2026-11-19 R3)."""
    return {**FIXTURE_WORK_NAMES, "sink": "moyka"} if kitchen else FIXTURE_WORK_NAMES
PLUMBING_RESERVE = 1.15
# A fixture's own parts (2026-11-13), by kind of fixture: (shop key, how many per fixture). A shower
# cabin or panel comes with its mixer; a kitchen sink takes the kitchen mixer and trap.
FIXTURE_PARTS: dict[str, tuple[tuple[str, int], ...]] = {
    "sink": (("smesitel_rakovina", 1), ("sifon_rakovina", 1), ("podvodka", 2)),
    "kitchen_sink": (("smesitel_oshxona", 1), ("sifon_oshxona", 1), ("podvodka", 2)),
    "bathtub": (("smesitel_vanna", 1), ("sifon_vanna", 1)),
    "shower": (("smesitel_dush", 1), ("sifon_dush", 1)),
    "shower_own_mixer": (("sifon_dush", 1),),
    "toilet": (("gofra_unitaz", 1), ("podvodka", 1)),
    # Hangs on a frame, which holds the cistern, the pan connector and the hose.
    "toilet_wall_hung": (("installyatsiya", 1),),
    "bidet": (("smesitel_bide", 1), ("sifon_rakovina", 1), ("podvodka", 2)),
}
# The word a fixture is counted by in a part's formula ("2 rakovina + 1 bide = 3 dona ...").
FIXTURE_PART_WORDS = {
    "sink": "rakovina", "kitchen_sink": "moyka", "bathtub": "vanna", "shower": "dush",
    "shower_own_mixer": "dush", "toilet": "unitaz", "toilet_wall_hung": "unitaz", "bidet": "bide",
}
FIXTURE_PART_LABELS = {
    "smesitel_rakovina": "Rakovina smesiteli", "smesitel_oshxona": "Oshxona smesiteli",
    "smesitel_vanna": "Vanna va dush smesiteli", "smesitel_dush": "Dush smesiteli", "smesitel_bide": "Gigiyenik smesitel",
    "sifon_rakovina": "Rakovina sifoni", "sifon_oshxona": "Oshxona sifoni", "sifon_vanna": "Vanna sifoni",
    "sifon_dush": "Dush poddoni sifoni", "gofra_unitaz": "Unitaz gofrasi", "podvodka": "Ulash shlangi (podvodka)",
    "installyatsiya": "Installyatsiya (osma unitaz uchun)",
    "trap_pol": "Pol trapi",
}
# A toilet that hangs on the wall (on a frame).
_WALL_HUNG = re.compile(r"osma|подвес|wall[- ]?hung|installyats|инсталляц", re.I)
# A shower sold with its own mixer: a cabin or a shower panel.
_OWN_MIXER = re.compile(r"kabin|кабин|cabin|panel|панел", re.I)
# A shower sold with its own glass, so it takes no screen (2026-11-18): a cabin, a panel, or a set named so.
_OWN_GLASS = re.compile(r"kabin|кабин|cabin|panel|панел|shishali|стекл|glass", re.I)
# A bath sold with its own glass screen (2026-11-18: the catalog's, named "(shishali)"); narrower than a
# shower's, as a "vanna paneli" is a bath's front panel (frontend lib/showerScreens bathHasOwnGlass).
_BATH_OWN_GLASS = re.compile(r"shishali|стекл|glass", re.I)
PIPE_LABELS = {
    "drain_50": "Kanalizatsiya quvuri Ø50",
    "drain_110": "Kanalizatsiya quvuri Ø110",
    "water_20": "Suv quvuri PPR Ø20",
}
PLUMBING_NORM_WARNING = "Narx taxminiy — do'konda bu quvur topilmadi, o'rtacha narx olindi."


def _fixture_role(furniture_id: str, row: object, names: dict[str, str]) -> str | None:
    """The plumbing role of a placed piece (bathtub, sink, ...), or None for anything else. Read
    from its name the same way the studio reads it (lib/furnitureRole.ts)."""
    from app.services.ai_designer import infer_role  # ai_designer imports this module

    name = (getattr(row, "name_uz", None) if row is not None else None) or names.get(furniture_id) or furniture_id
    role = infer_role(getattr(row, "category", None) if row is not None else None, str(name))
    return role if role in PLUMBING_ROLES else None


def _kitchen_set_line(item: dict, row: object) -> "ComputedLine | None":
    """A kitchen set's line, or None for any other piece (prod e2e 2026-11-18). A kitchen set is made
    to measure and sold by the running metre: the catalog price over the catalog length, times the
    length the studio fitted to the wall (the placed piece's ``lengthCm``; its whole length without one)."""
    from app.services.ai_designer import infer_role  # ai_designer imports this module

    if row is None or not getattr(row, "is_active", False):
        return None
    if infer_role(getattr(row, "category", None), str(getattr(row, "name_uz", "") or "")) != "kitchen_set":
        return None
    price = getattr(row, "price_uzs", None)
    catalog_m = (_float(getattr(row, "footprint_w", None)) or 0) / 100
    if not price or price <= 0 or catalog_m <= 0:
        return None
    k = _float(item.get("scaleOverride")) or 1
    fitted_cm = _float(item.get("lengthCm"))
    fitted_m = round((fitted_cm / 100) if fitted_cm and fitted_cm > 0 else catalog_m * k, 2)
    per_m = round(int(price) / catalog_m)
    fmt = lambda n: f"{n:,}".replace(",", " ")  # noqa: E731
    return _make_line(
        label=f"Jihoz: {row.name_uz}",
        formula=f"{fmt(int(price))} so'm ÷ {catalog_m:.2f} m = {fmt(per_m)} so'm/m × {fitted_m:.2f} m",
        qty=fitted_m, unit="m", price_uzs=per_m, category="jihoz", **_source(row),
    )


# Cabinet furniture that comes flat-packed and is assembled on site (2026-12-05), by what the piece
# is for (ai_designer.infer_role, read from its name, then its shop category): wardrobes, shelving
# and chests of drawers, beds, bedside tables, TV stands, desks. Not upholstered pieces (a sofa,
# an armchair), chairs, tables, rugs, decor, appliances or plumbing; a kitchen set is assembled by
# the metre, on a line of its own.
ASSEMBLED_FURNITURE_ROLES: frozenset[str] = frozenset({"wardrobe", "shelf", "bed", "nightstand", "tv_unit", "desk"})


def _furniture_lines(room: "Room", catalog: "dict | None" = None) -> list[ComputedLine]:
    """One line per distinct placed furniture item (qty = how many placed).

    Reads room.state['furniture'] — the array PlacedFurniture entries the
    studio saves, each carrying a furniture_id slug. A piece from a shop's
    catalog (a Furniture row, id a UUID) handed in through ``catalog`` under
    furniture_catalog_key(id) names its shop and is labelled from the row; it
    is priced at the row's current ``price_uzs`` when it has one, so a shop's
    price change reaches the estimate. A row that is inactive (or missing:
    deleted since it was placed) is ignored. Otherwise, in order of
    preference:
      1. A per-item ``unitPriceUzs`` snapshot on the placed entry itself —
         set at import time for a user's own uploaded model, since there is
         no shared slug to look up a price by (each upload mints its own id).
      2. FURNITURE_CATALOG_PRICES_UZS, for built-in catalog slugs.
      3. furniture_fallback_price (by name and role, else FURNITURE_FALLBACK_PRICE_UZS), flagged approximate rather than
         silently omitted — an "equipment" total that quietly excludes some
         of the room's own furniture would be misleading, not just
         incomplete.
    """
    state: dict = room.state or {}
    placed: list = state.get("furniture") or []
    if not placed:
        return []

    counts: dict[str, int] = {}
    names: dict[str, str] = {}
    snapshot_prices: dict[str, int] = {}
    lines: list[ComputedLine] = []
    for item in placed:
        if not isinstance(item, dict) or is_owned(item):
            continue  # a piece the room already held is never bought (room scan)
        fid = item.get("furniture_id")
        if not fid:
            continue
        kitchen = _kitchen_set_line(item, (catalog or {}).get(furniture_catalog_key(fid)))
        if kitchen is not None:
            lines.append(kitchen)
            continue
        counts[fid] = counts.get(fid, 0) + 1
        name = item.get("name")
        if name and fid not in names:
            names[fid] = str(name)
        snap = item.get("unitPriceUzs")
        if isinstance(snap, (int, float)) and snap > 0 and fid not in snapshot_prices:
            snapshot_prices[fid] = int(snap)

    for furniture_id, qty in sorted(counts.items()):
        row = (catalog or {}).get(furniture_catalog_key(furniture_id))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        if _fixture_role(furniture_id, row, names) is not None:
            continue  # listed under "santexnika" by _plumbing_lines
        row_price = getattr(row, "price_uzs", None) if row is not None else None
        price = (
            (int(row_price) if row_price and row_price > 0 else None)
            or snapshot_prices.get(furniture_id)
            or FURNITURE_CATALOG_PRICES_UZS.get(furniture_id)
        )
        is_approximate = price is None or getattr(row, "price_estimated", False) is True
        label = (getattr(row, "name_uz", None) if row is not None else None) or names.get(furniture_id) or furniture_id
        if price is None:
            price = furniture_fallback_price(row, label)
        lines.append(_make_line(
            label=f"Jihoz: {label}",
            formula=f"{qty} dona × {price:,} so'm".replace(",", " "),
            qty=qty,
            unit="dona",
            price_uzs=price,
            category="jihoz",
            **(_source(row) if row is not None else {}),
            is_approximate=is_approximate,
            warning=(
                "Narx taxminiy — bu jihoz uchun aniq narx bazada yo'q."
                if is_approximate else None
            ),
        ))
    return lines


def _assembly_work_lines(room: "Room", catalog: "dict | None", furniture: list[ComputedLine]) -> list[ComputedLine]:
    """«Ish: mebel yig'ish» per piece of cabinet furniture (ASSEMBLED_FURNITURE_ROLES) and «Ish: oshxona
    garniturasini yig'ish» per running metre of kitchen set (2026-12-05), both approximate.
    *furniture* is _furniture_lines' answer for the room: a kitchen set is its line by the metre."""
    kitchen_m = sum(ln.qty for ln in furniture if ln.category == "jihoz" and ln.unit == "m")
    names: dict[str, str] = {}
    assembled = 0
    for item in (room.state or {}).get("furniture") or []:
        if not isinstance(item, dict) or not item.get("furniture_id") or is_owned(item):
            continue
        fid = item["furniture_id"]
        if item.get("name") and fid not in names:
            names[fid] = str(item["name"])
        row = (catalog or {}).get(furniture_catalog_key(fid))
        if row is not None and not getattr(row, "is_active", False):
            row = None
        if row is not None and _kitchen_set_line(item, row) is not None:
            continue
        if _fixture_role(fid, row, names) is not None:
            continue
        name = (getattr(row, "name_uz", None) if row is not None else None) or names.get(fid) or fid
        if _furniture_role(row, name) in ASSEMBLED_FURNITURE_ROLES:
            assembled += 1
    return [ln for ln in (
        _finish_work_line("Ish: mebel yig'ish", assembled, "dona", "work_furniture_assembly_uzs", "jihoz",
                          is_approximate=True),
        _finish_work_line("Ish: oshxona garniturasini yig'ish", kitchen_m, "m", "work_kitchen_set_m_uzs", "jihoz",
                          is_approximate=True),
    ) if ln is not None]
