"""Match the objects a LiDAR scan found in a room to catalog models (pure: no database, no I/O).

Scan objects are stored by routers/rooms.py upload_room_scan: category, x, y (metres, origin = the
room's bbox-min corner, the frame of ``geometry.vertices``), width, depth, height, rotation (angle of
the object's local X / width axis in the (x, y) plane) and confidence. The Studio's PlacedFurniture is in
mm, centred on the MEAN of the vertices, with the front of a piece at (sin r, cos r) (see plumbing.py).
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any, Literal

from app.services.plumbing import _js_round, _room_walls, _wall_walk
from app.services.room_scan_subtype import scan_subtypes

SIZE_TOLERANCE = 0.35   # longest side further off than this: «o'lchami farq qiladi»
#: A catalog piece is in the scanned object's size class when neither footprint side (longest to
#: longest, shortest to shortest) is more than this many times larger or smaller. Out of the class it
#: is never the match, only an alternative: the 1.57 × 1.18 m table of f6bae692 (2026-12-18) became an
#: oval 163 × 92 cm coffee table. With nothing in the class the object stays generic (its own size).
SIZE_CLASS_RATIO = 1.25
SCALE_TOLERANCE = 0.12  # within this the model may be scaled to the object (scaleOverride)
SNAP_DEG = 10.0         # a facing this close to a wall's normal is snapped to it
WALL_TOUCH_M = 0.25     # an object this close to a wall (edge to wall) stands against it
MAX_ALTERNATIVES = 8
INSET_M = 0.1           # how far inside the wall an outside object is put back
PARALLEL_DEG = 20.0     # a wall this close to the width axis is "behind" the object

SCAN_LABELS: dict[str, str] = {
    "sofa": "Divan", "bed": "Karavot", "storage": "Shkaf", "table": "Stol", "chair": "Stul",
    "refrigerator": "Muzlatkich", "stove": "Plita", "television": "Televizor",
    "washer": "Kir yuvish mashinasi", "sink": "Rakovina", "toilet": "Unitaz", "bathtub": "Vanna",
    "fireplace": "Kamin", "stairs": "Zina", "other": "Boshqa narsa",
}
KITCHEN_SINK_LABEL = "Moyka"
#: A scanned object's subtype (room_scan_subtype) names it more closely than its category.
SUBTYPE_LABELS: dict[str, str] = {
    "round_table": "Dumaloq stol", "l_table": "Burchakli stol", "coffee_table": "Jurnal stoli",
    "dining_table": "Ovqatlanish stoli", "corner_sofa": "Burchakli divan", "armchair": "Kreslo",
    "office_chair": "Ofis stuli", "visitor_chair": "Mehmon stuli", "stool": "Taburet",
    "dining_chair": "Stul", "shelf": "Javon",
    "cabinet": "Shkaf",
}
_SHAPE = {
    "round_table": re.compile(r"dumaloq|oval|круг|овал|round", re.I),
    "l_table": re.compile(r"burchak|углов|corner|l-shaped|г-образ", re.I),
    "corner_sofa": re.compile(r"burchak|углов|corner|l-shaped|г-образ|п-образ", re.I),
    "stool": re.compile(r"taburet|табурет|stool|\bbar\b|барн", re.I),
}
# Subtypes a catalog piece fits by what it is for (ai_designer.infer_role).
_SUBTYPE_ROLE = {
    "coffee_table": "coffee_table", "dining_table": "dining_table", "armchair": "armchair",
    "office_chair": "desk_chair", "dining_chair": "dining_chair", "shelf": "shelf", "cabinet": "wardrobe",
}

# What kind of piece the scanned object is, as the roles a catalog piece may have (ai_designer.infer_role),
# best first. A piece of another role is never the match (only an alternative): RoomPlan says just
# "table" for a desk and a coffee table alike, and the size alone picked «Jurnal stoli» for office
# desks (2026-12-11). None: the kind is not known, any piece of the category may match by size.
_KIND_ROLES = {
    "coffee_table": ("coffee_table",), "dining_table": ("dining_table", "desk"),
    "office_chair": ("desk_chair",), "dining_chair": ("dining_chair",), "armchair": ("armchair",),
    # A four-legged chair at a desk (room_scan_extras.apply_chair_kind): a plain chair stands in.
    "visitor_chair": ("dining_chair", "desk_chair"),
}
LOW_TABLE_M = 0.6        # a table lower than this is a coffee table; at or above, a desk or dining table
DESK_LONG_M = (1.0, 2.2)  # a desk-height table this long ...
DESK_DEEP_M = 0.85        # ... and at most this deep is read as a desk first


def _kind_roles(cat: str, subtypes: list[str], ol: float, os_: float, h: float) -> tuple[str, ...] | None:
    for st in subtypes:
        if st in _KIND_ROLES:
            return _KIND_ROLES[st]
    if cat != "table" or h <= 0:
        return None
    if h < LOW_TABLE_M:
        return ("coffee_table",)
    desk_like = "round_table" not in subtypes and DESK_LONG_M[0] <= ol <= DESK_LONG_M[1] and os_ <= DESK_DEEP_M
    return ("desk", "dining_table") if desk_like else ("dining_table", "desk")


_FURNITURE_CATEGORY = {"sofa": "divan", "bed": "karavot", "table": "stol", "chair": "stul", "storage": "shkaf"}
_ROLE_CATEGORY = {"toilet": "toilet", "bathtub": "bathtub", "sink": "sink"}
_NAME = {
    "refrigerator": (re.compile(r"muzlatkich|холодильник|refrigerator|fridge", re.I), None),
    "stove": (re.compile(r"plita|плита|stove|cooker|duxovka", re.I), re.compile(r"vityajka|вытяжк|hood", re.I)),
    "television": (re.compile(r"televizor|телевизор|\btv\b", re.I), re.compile(r"tumba|тумб|stand|stol|стол", re.I)),
}
_UNRECOGNISED = ("fireplace", "stairs", "other")
#: RoomPlan's rectangular table: a round or oval piece is the last pick (f6bae692's oval table).
_RECTANGULAR = "TableShapeType.rectangular"
_MIN_SIDE = 0.05  # metres: a zero or negative scanned side is compared as this


@dataclass
class CatalogPick:
    furniture_id: str
    name: str
    category: str
    placement: str
    footprint_w: float | None
    footprint_d: float | None
    height_cm: float | None
    price_uzs: int | None
    thumbnail_key: str | None

    @classmethod
    def from_row(cls, row: Any) -> "CatalogPick":
        return cls(
            furniture_id=str(row.id), name=row.name_uz or "", category=row.category or "",
            placement=getattr(row, "placement", None) or "pol",
            footprint_w=_opt(row.footprint_w), footprint_d=_opt(row.footprint_d),
            height_cm=_opt(row.height_cm),
            price_uzs=row.price_uzs, thumbnail_key=row.thumbnail_key,
        )


@dataclass
class ScanMatch:
    index: int
    category: str
    kind: Literal["furniture", "washer", "kitchen_sink", "unrecognised"]
    label: str
    size_m: dict[str, float]
    confidence: str
    default_checked: bool
    size_differs: bool
    x_mm: int
    y_mm: int
    rotation: float
    scale: float | None
    wall_id: str | None
    position_mm: int | None
    match: CatalogPick | None
    alternatives: list[CatalogPick] = field(default_factory=list)
    #: What kind of table / sofa / chair / storage RoomPlan saw (iOS 17+), or None.
    subtype: str | None = None
    #: A desk row joined from several scanned tables (room_scan_extras.merge_table_rows): all their
    #: indexes; None for an object as scanned.
    merged_from: list[int] | None = None
    #: Furniture with no catalog piece of its kind and size class: it stays a generic object of its
    #: scanned size (size_m) at the scanned place; the alternatives are only offered.
    generic: bool = False


def _opt(v: Any) -> float | None:
    """Numeric DB columns arrive as Decimal; the maths and the JSON want float."""
    return None if v is None else _num(v)


def _num(v: Any, default: float = 0.0) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    return f if math.isfinite(f) else default


def _role(row: Any) -> str:
    from app.services.ai_designer import infer_role  # lazy: ai_designer imports smeta
    return infer_role(row.category, row.name_uz or "")


def _candidates(cat: str, rows: list, kitchen: bool, under_tv: bool, touches_wall: bool,
                kind: tuple[str, ...] | None = None) -> list:
    out = []
    for r in rows:
        placement = getattr(r, "placement", None) or "pol"
        if placement == "shift" or (placement == "devor" and not touches_wall):
            continue
        name = r.name_uz or ""
        if cat == "storage" and under_tv:
            ok = _role(r) == "tv_unit"
        elif cat in _FURNITURE_CATEGORY:
            ok = r.category == _FURNITURE_CATEGORY[cat]
            # an office chair or an armchair the shop filed elsewhere (an armchair under "divan")
            if not ok and kind and r.category in _FURNITURE_CATEGORY.values():
                ok = _role(r) in kind
        elif cat in _NAME:
            inc, exc = _NAME[cat]
            ok = r.category == "boshqa" and bool(inc.search(name)) and not (exc and exc.search(name))
        elif cat in _ROLE_CATEGORY:
            ok = _role(r) == _ROLE_CATEGORY[cat]
        else:
            ok = False
        if ok:
            out.append(r)
    return out


def _subtype_hits(r: Any, subtypes: list[str]) -> int:
    """How many of the scanned object's subtypes this catalog piece fits (by name or role)."""
    if not subtypes:
        return 0
    name = r.name_uz or ""
    role = None
    hits = 0
    for st in subtypes:
        if st in _SHAPE:
            hits += bool(_SHAPE[st].search(name))
        elif st in _SUBTYPE_ROLE:
            role = role or _role(r)
            hits += role == _SUBTYPE_ROLE[st]
    return hits


def _sides(a: float, b: float) -> tuple[float, float]:
    a, b = max(a, _MIN_SIDE), max(b, _MIN_SIDE)
    return (a, b) if a >= b else (b, a)


def _score(r: Any, ol: float, os_: float, oh: float) -> float | None:
    fw, fd, hc = _num(r.footprint_w), _num(r.footprint_d), _num(r.height_cm)
    if fw <= 0 or fd <= 0:
        return None
    rl, rs = _sides(fw / 100, fd / 100)
    s = abs(math.log(rl / ol)) + abs(math.log(rs / os_))
    if hc > 0 and oh > 0:
        s += 0.5 * abs(math.log(hc / 100 / oh))
    return s


#: Corner pieces: RoomPlan's box may hold one arm only, so just the longest side is compared.
_CORNER_SUBTYPES = ("corner_sofa", "l_table")


def _in_size_class(r: Any, ol: float, os_: float, long_only: bool = False) -> bool:
    rl, rs = _sides(_num(r.footprint_w) / 100, _num(r.footprint_d) / 100)
    lim = math.log(SIZE_CLASS_RATIO) + 1e-9
    return abs(math.log(rl / ol)) <= lim and (long_only or abs(math.log(rs / os_)) <= lim)


def _corners(cx: float, cz: float, ax: float, az: float, w: float, d: float) -> list[tuple[float, float]]:
    bx, bz = -az, ax
    return [(cx + sa * ax * w / 2 + sb * bx * d / 2, cz + sa * az * w / 2 + sb * bz * d / 2)
            for sa, sb in ((1, 1), (1, -1), (-1, -1), (-1, 1))]


def _overlap(p: list, q: list) -> bool:
    """Two convex quads overlap (separating-axis test; touching edges do not count)."""
    for poly in (p, q):
        for i in range(4):
            ex, ez = poly[(i + 1) % 4][0] - poly[i][0], poly[(i + 1) % 4][1] - poly[i][1]
            nx, nz = -ez, ex
            pa = [nx * x + nz * z for x, z in p]
            qa = [nx * x + nz * z for x, z in q]
            if max(pa) <= min(qa) + 1e-9 or max(qa) <= min(pa) + 1e-9:
                return False
    return True


def _inside(px: float, pz: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    for i in range(n):
        (x1, z1), (x2, z2) = poly[i], poly[(i + 1) % n]
        if (z1 > pz) != (z2 > pz) and px < (x2 - x1) * (pz - z1) / (z2 - z1) + x1:
            inside = not inside
    return inside


def _seg_nearest(px: float, pz: float, w: dict) -> tuple[float, float, float]:
    hx, hz = w["dirX"] * w["length"] / 2, w["dirZ"] * w["length"] / 2
    ax, az = w["midX"] - hx, w["midZ"] - hz
    t = max(0.0, min(w["length"], (px - ax) * w["dirX"] + (pz - az) * w["dirZ"]))
    qx, qz = ax + w["dirX"] * t, az + w["dirZ"] * t
    return qx, qz, math.hypot(px - qx, pz - qz)


def _clamp_inside(px: float, pz: float, poly: list, walls: list[dict]) -> tuple[float, float]:
    if len(poly) < 3 or not walls or _inside(px, pz, poly):
        return px, pz
    best = min(((_seg_nearest(px, pz, w), w) for w in walls), key=lambda t: t[0][2])
    (qx, qz, _), _w = best
    for w in walls:  # inset from every wall the point is beside (a corner needs two)
        d = (qx - w["midX"]) * w["nx"] + (qz - w["midZ"]) * w["nz"]
        along = (qx - w["midX"]) * w["dirX"] + (qz - w["midZ"]) * w["dirZ"]
        if abs(along) <= w["length"] / 2 + INSET_M and d < INSET_M:
            qx, qz = qx + w["nx"] * (INSET_M - d), qz + w["nz"] * (INSET_M - d)
    if not _inside(qx, qz, poly):
        return 0.0, 0.0
    return qx, qz


def _angle_diff(a: float, b: float) -> float:
    return abs((a - b + math.pi) % (2 * math.pi) - math.pi)


#: A storage piece is in the size class only when its height is too (office 24fffda9, 2026-12-19:
#: a 1.64 m bookcase became a 0.68 m TV stand of the same footprint). Other categories compare the
#: footprint only: a bed's or a sofa's scanned height is not the catalog's headboard or backrest.
_HEIGHT_CLASS_CATEGORIES = ("storage",)
#: A piece made for children: the match only in a children's room (rooms.room_type "bolalar").
_KIDS = re.compile(r"bolalar|\bkids?\b|детск|child", re.I)
KIDS_ROOM_TYPES = ("bolalar",)


def _height_in_class(r: Any, oh: float) -> bool:
    hc = _num(r.height_cm)
    if hc <= 0 or oh <= 0:
        return True
    return abs(math.log(hc / 100 / oh)) <= math.log(SIZE_CLASS_RATIO) + 1e-9


def match_scan_objects(objects: list[dict], rows: list, geometry: dict, kitchen: bool,
                       room_type: str | None = None) -> list[ScanMatch]:
    verts = [(_num(v[0]), _num(v[1])) for v in ((geometry or {}).get("vertices") or []) if len(v) >= 2]
    n = len(verts)
    mean_x = sum(v[0] for v in verts) / n if n else 0.0
    mean_y = sum(v[1] for v in verts) / n if n else 0.0
    poly = [(x - mean_x, y - mean_y) for x, y in verts]
    walls = _room_walls(geometry)
    walk = _wall_walk(walls) if walls else {}

    boxes: list[dict] = []
    for o in objects:
        w, d = max(_num(o.get("width")), 0.0), max(_num(o.get("depth")), 0.0)
        rot = _num(o.get("rotation"))
        px, pz = _clamp_inside(_num(o.get("x")) - mean_x, _num(o.get("y")) - mean_y, poly, walls)
        boxes.append({"x": px, "z": pz, "w": w, "d": d, "h": max(_num(o.get("height")), 0.0),
                      "ax": math.cos(rot), "az": math.sin(rot)})

    tv_quads = [_corners(b["x"], b["z"], b["ax"], b["az"], b["w"], b["d"])
                for o, b in zip(objects, boxes) if o.get("category") == "television"]

    out: list[ScanMatch] = []
    for i, (o, b) in enumerate(zip(objects, boxes)):
        cat = str(o.get("category") or "other")
        conf = str(o.get("confidence") or "medium")
        px, pz, ax, az = b["x"], b["z"], b["ax"], b["az"]
        bx, bz = -az, ax

        # the walls the object stands against (edge to wall within WALL_TOUCH_M)
        touching = []
        for w in walls:
            d = (px - w["midX"]) * w["nx"] + (pz - w["midZ"]) * w["nz"]
            along = (px - w["midX"]) * w["dirX"] + (pz - w["midZ"]) * w["dirZ"]
            half = abs(ax * w["nx"] + az * w["nz"]) * b["w"] / 2 + abs(bx * w["nx"] + bz * w["nz"]) * b["d"] / 2
            if -0.1 <= d <= half + WALL_TOUCH_M and abs(along) <= w["length"] / 2 + WALL_TOUCH_M:
                touching.append((d - half, w))
        touching.sort(key=lambda t: t[0])

        # which way the front points
        front = None
        for _, w in touching:
            if abs(w["dirX"] * ax + w["dirZ"] * az) >= math.cos(math.radians(PARALLEL_DEG)):
                front = (w["nx"], w["nz"])
                break
        if front is None:
            front = (bx, bz) if (bx * -px + bz * -pz) >= 0 else (-bx, -bz)
        rotation = math.atan2(front[0], front[1])
        snap = min(((_angle_diff(rotation, math.atan2(w["nx"], w["nz"])), math.atan2(w["nx"], w["nz"]))
                    for w in walls), default=None)
        if snap and snap[0] <= math.radians(SNAP_DEG):
            rotation = snap[1]

        subtypes = scan_subtypes(cat, o.get("attributes") if isinstance(o.get("attributes"), list) else [])
        if not subtypes and isinstance(o.get("subtype"), str) and o["subtype"] in SUBTYPE_LABELS:
            subtypes = [o["subtype"]]
        override = o.get("subtype_override")
        if isinstance(override, str) and override in SUBTYPE_LABELS:
            subtypes = [override, *(s for s in subtypes if s not in (override, "dining_chair"))]
        subtype = subtypes[0] if subtypes else None
        label = SUBTYPE_LABELS.get(subtype or "") or SCAN_LABELS.get(cat, SCAN_LABELS["other"])
        base: dict[str, Any] = dict(
            index=int(o.get("_index", i)), category=cat, label=label, confidence=conf, subtype=subtype,
            merged_from=list(o["merged_from"]) if isinstance(o.get("merged_from"), list) else None,
            size_m={"width": round(b["w"], 3), "depth": round(b["d"], 3), "height": round(b["h"], 3)},
            x_mm=_js_round(px * 1000), y_mm=_js_round(pz * 1000), rotation=rotation,
            scale=None, wall_id=None, position_mm=None, match=None, alternatives=[], size_differs=False,
        )

        if cat == "washer" or (cat == "sink" and kitchen):
            wall = min(walls, key=lambda w: _seg_nearest(px, pz, w)[2], default=None)
            if wall is not None:
                st = walk[wall["id"]]
                along_mm = ((px - st["startX"]) * st["dirX"] + (pz - st["startZ"]) * st["dirZ"]) * 1000
                base["wall_id"] = wall["id"]
                base["position_mm"] = _js_round(max(0.0, min(wall["length"] * 1000, along_mm)))
            kind = "washer" if cat == "washer" else "kitchen_sink"
            out.append(ScanMatch(kind=kind, default_checked=conf != "low",
                                 **{**base, "label": label if cat == "washer" else KITCHEN_SINK_LABEL}))
            continue
        if touching:
            base["wall_id"] = touching[0][1]["id"]
        if cat in _UNRECOGNISED or cat not in (*_FURNITURE_CATEGORY, *_NAME, *_ROLE_CATEGORY):
            out.append(ScanMatch(kind="unrecognised", default_checked=False, **base))
            continue

        under_tv = cat == "storage" and any(
            _overlap(_corners(px, pz, ax, az, b["w"], b["d"]), q) for q in tv_quads)
        ol, os_ = _sides(b["w"], b["d"])
        kind = _kind_roles(cat, subtypes, ol, os_, b["h"])
        rectangular = cat == "table" and _RECTANGULAR in (o.get("attributes") or [])
        scored = []
        for r in _candidates(cat, rows, kitchen, under_tv, bool(touching), kind):
            s = _score(r, ol, os_, b["h"])
            if s is not None:
                role = _role(r) if kind else None
                rank = 0 if kind is None else (kind.index(role) if role in kind else len(kind))
                hits = _subtype_hits(r, subtypes)
                clash = rectangular and bool(_SHAPE["round_table"].search(r.name_uz or ""))
                eligible = not clash and _in_size_class(
                    r, ol, os_, long_only=hits > 0 and any(st in _CORNER_SUBTYPES for st in subtypes))
                if cat in _HEIGHT_CLASS_CATEGORIES:
                    eligible = eligible and _height_in_class(r, b["h"])
                # A TV stand is storage under a TV only; a kids' piece belongs in a kids' room.
                if cat == "storage" and not under_tv and _role(r) == "tv_unit":
                    eligible = False
                if room_type not in KIDS_ROOM_TYPES and _KIDS.search(r.name_uz or ""):
                    eligible = False
                scored.append((s, r, hits - clash, rank, eligible))
        # A piece of the kind the object is (a desk, an office chair) comes first, then one of the
        # shape RoomPlan saw (a round table, a corner sofa), then the closest size; with no kind and
        # no subtype this is the size order as before.
        scored.sort(key=lambda t: (t[3], -t[2], t[0]))
        if not scored:
            out.append(ScanMatch(kind="furniture", default_checked=False, generic=True, **base))
            continue
        # The match is the first piece of its kind in the size class; none: no wrong product on the
        # line, the object stays generic and the others are there to pick from.
        # A round piece for a rectangular table is never the match either.
        pick = next((t for t in scored if (kind is None or t[3] < len(kind)) and t[4]), None)
        if pick is None:
            base["alternatives"] = [CatalogPick.from_row(t[1]) for t in scored][:MAX_ALTERNATIVES]
            out.append(ScanMatch(kind="furniture", default_checked=False, generic=True, **base))
            continue
        alts = [CatalogPick.from_row(t[1]) for t in scored if t[1] is not pick[1]]
        best = pick[1]
        rl, _rs = _sides(_num(best.footprint_w) / 100, _num(best.footprint_d) / 100)
        base["size_differs"] = abs(rl / ol - 1) > SIZE_TOLERANCE
        ratio = ol / rl
        if abs(ratio - 1) <= SCALE_TOLERANCE and round(ratio, 2) != 1.0:
            base["scale"] = round(ratio, 2)
        base["match"] = CatalogPick.from_row(best)
        base["alternatives"] = alts[:MAX_ALTERNATIVES]
        out.append(ScanMatch(kind="furniture", default_checked=conf != "low", **base))
    return out
