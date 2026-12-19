"""Room-scan objects RoomPlan misses or mislabels (pure: no database, no I/O, no model call).

RoomPlan has no category for a monitor, a PC, an air conditioner, a projector or a whiteboard, calls a
classroom's four-legged chairs ``ChairType.dining`` and returns a long desk row as several tables
(prod 44ef415a, a computer classroom, 2026-12-12). This module:

* reads the extra ``objects`` / ``chairs`` fields the per-wall vision call (room_finish) now returns
  into clean, capped values (:func:`parse_extras`, :func:`merge_extras`);
* turns those wall-relative objects into boxes in the scan frame (:func:`equipment_boxes`), stored as
  ``room_scan.finish_analysis.equipment`` and drawn by the Studio as the owner's own («Sizniki»)
  pieces, never priced;
* joins collinear, touching tables into one row (:func:`merge_table_rows`, geometry only);
* corrects a chair RoomPlan read as a dining chair (:func:`apply_chair_kind`).

Frames: the scan frame is metres with the room's bbox-min corner at 0,0 (``geometry.vertices``, and
``room_scan.objects`` x / y); ``rotation`` is the angle of a box's width axis in that plane, as
RoomPlan's objects have it. ``plumbing._room_walls`` is the same plane centred on the vertices' mean.
"""
from __future__ import annotations

import math
from typing import Any

from app.services.plumbing import _room_walls

#: radiator since 2026-12-19 (living room f6bae692: the one under the window was never reported).
EQUIPMENT_TYPES = ("monitor", "pc", "ac", "projector", "whiteboard", "tv", "radiator")
MOUNTS = ("wall", "desk", "floor", "ceiling")
CHAIR_KINDS = ("office", "visitor", "dining", "none")

EQUIPMENT_LABELS: dict[str, str] = {
    "monitor": "Monitor", "pc": "Kompyuter bloki", "ac": "Konditsioner",
    "projector": "Proyektor", "whiteboard": "Doska", "tv": "Televizor", "desk": "Stol",
    "radiator": "Radiator",
}
#: Box size (width along the wall or row, depth, height), metres.
SIZES: dict[str, tuple[float, float, float]] = {
    "monitor": (0.55, 0.18, 0.42), "pc": (0.2, 0.45, 0.42), "ac": (0.9, 0.22, 0.3),
    "projector": (0.35, 0.3, 0.12), "whiteboard": (1.8, 0.03, 1.2), "tv": (1.2, 0.07, 0.7),
    "radiator": (0.8, 0.1, 0.55),
}
#: Where a type is when the model names no usable mount.
DEFAULT_MOUNT = {"monitor": "desk", "pc": "floor", "ac": "wall", "projector": "ceiling",
                 "whiteboard": "wall", "tv": "wall", "radiator": "wall"}
#: Bottom edge above the floor for a wall-mounted type when the model gives no height, metres.
DEFAULT_WALL_ELEVATION = {"ac": 2.3, "whiteboard": 0.9, "tv": 1.0, "monitor": 1.2, "pc": 0.8,
                          "projector": 2.2, "radiator": 0.12}
#: The most of a type kept in a room: monitors and PCs come in rows; the rest are a few at most.
#: "desk" is never asked of the model: it is the desk drawn under desk items RoomPlan found no table for.
MAX_PER_TYPE = {"monitor": 40, "pc": 40, "ac": 3, "projector": 2, "whiteboard": 2, "tv": 3, "desk": 6,
                "radiator": 6}
DESK_DEPTH_M = 0.6
DESK_MARGIN_M = 0.3      # the drawn desk runs this much past its outer items
MAX_COUNT = 30           # one entry's count (a row of monitors along one wall)
MAX_ENTRIES = 8          # entries kept from one call
MIN_CONFIDENCE = 0.4     # an entry below this is dropped
#: Types one thing in the room seen from several walls (a ceiling projector) rather than one per wall.
ROOM_SINGLETONS = ("projector",)
PROJECTOR_DROP_M = 0.45  # a ceiling mount hangs the projector this far below the ceiling
DESK_H_DEFAULT = 0.75    # no table to stand on: a desk this high, this far off the wall
DESK_OFF_WALL_M = 0.4    # a desk group's distance from its wall when the model gives none
MAX_OFF_WALL_M = 6.0
NEAR_ROW_M = 0.8         # a desk row this close to where the model put a desk group carries it
#: Desk items with no row that near go onto the nearest meeting table (at least MEETING_TABLE_DEPTH_M
#: deep: worked at from both sides) this close (m) rather than a desk drawn along the wall (office
#: daa356c3, 2026-12-19: a monitor and a PC "on a desk" 0.4 m off wall 0, the 3.01 × 1.35 m
#: conference table's edge 1.06 m further, two plain desks drawn where none stand). A classroom's
#: 0.7 m desk rows are as near to the wall desks RoomPlan missed, so a row alone is not enough.
FAR_ROW_M = 2.0
MEETING_TABLE_DEPTH_M = 1.0
MONITOR_PITCH_M = 0.5    # at most one monitor per this much row length
#: Filling desk rows from the scan (computer classroom ac3dbc02, 2026-12-12: ~20 monitors on 3 rows,
#: the per-wall calls saw 2). A frame shows the few screens in front of one wall; the scan knows every
#: row and the chairs at it. Once the model has seen monitors on desks, a row gets one monitor a seat:
#: the chairs within SEAT_NEAR_M of it, or, with no chair there, one per SEAT_PITCH_M of its length.
SEAT_NEAR_M = 1.0
SEAT_PITCH_M = 0.8
FILL_ROW_MIN_M = 1.0     # a shorter table is a side table, never filled
FILL_MIN_ROWS = 2        # every long row is filled only in a room with this many (a classroom, an office)

# ── table rows ────────────────────────────────────────────────────────────────
ROW_ANGLE_DEG = 10.0     # tables whose long axes differ by less than this are parallel
ROW_LATERAL_M = 0.3      # ... whose centre lines are this close across ...
ROW_GAP_M = 1.0          # ... whose ends are this close (RoomPlan loses the desk behind a chair) ...
ROW_HEIGHT_M = 0.1       # ... of about the same height ...
ROW_DEPTH_M = 0.4        # ... and depth form one row
ROW_MIN_H = 0.6          # a lower table (a coffee table) never joins a row
ROW_MAX_LEN = 12.0


def _num(v: Any, default: float = 0.0) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    return f if math.isfinite(f) else default


def _frac(v: Any) -> float | None:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        return None
    return min(1.0, max(0.0, float(v)))


# ── the model's answer ────────────────────────────────────────────────────────
def _parse_object(e: Any) -> dict | None:
    if not isinstance(e, dict) or e.get("type") not in EQUIPMENT_TYPES:
        return None
    t = e["type"]
    count = e.get("count", 1)
    if isinstance(count, bool) or not isinstance(count, (int, float)) or not math.isfinite(count):
        count = 1
    count = max(1, min(MAX_COUNT, int(round(count))))
    conf = _frac(e.get("confidence"))
    conf = 0.5 if conf is None else conf
    if conf < MIN_CONFIDENCE:
        return None
    mount = e.get("mount") if e.get("mount") in MOUNTS else DEFAULT_MOUNT[t]
    if t == "projector":
        mount = "ceiling"
    if t in ("ac", "whiteboard", "tv"):
        mount = "wall"
    x = _frac(e.get("x"))
    out: dict = {"type": t, "count": count, "mount": mount, "x": 0.5 if x is None else round(x, 3),
                 "confidence": round(conf, 2)}
    spread = _frac(e.get("spread"))
    if spread is not None and spread > 0:
        out["spread"] = round(spread, 3)
    h = e.get("height_m")
    if not isinstance(h, bool) and isinstance(h, (int, float)) and math.isfinite(h) and 0 <= h <= 4:
        out["height_m"] = round(float(h), 2)
    off = e.get("off_wall_m")
    if mount in ("desk", "floor") and not isinstance(off, bool) and isinstance(off, (int, float)) \
            and math.isfinite(off) and 0 <= off <= MAX_OFF_WALL_M:
        out["off_wall_m"] = round(float(off), 2)
    return out


def parse_extras(tool_input: Any) -> tuple[list[dict], str | None]:
    """The ``objects`` and ``chairs`` of one ``report_finish`` answer: valid entries only (at most
    :data:`MAX_ENTRIES`, the most confident), and the chair kind or ``None``. Never raises."""
    if not isinstance(tool_input, dict):
        return [], None
    raw = tool_input.get("objects")
    objs = [p for p in (_parse_object(e) for e in raw) if p] if isinstance(raw, list) else []
    objs.sort(key=lambda o: -o["confidence"])
    chairs = tool_input.get("chairs")
    return objs[:MAX_ENTRIES], chairs if chairs in CHAIR_KINDS and chairs != "none" else None


def merge_extras(per_wall: list[tuple[str, list[dict]]], chair_votes: list[tuple[str, float]]
                 ) -> tuple[list[dict], str | None]:
    """All walls' entries (each tagged ``wall_id``) and the room's chair kind.

    A room singleton (a ceiling projector) is seen from several walls: one entry, the most
    confident, with the largest count any wall gave. Every type is capped at :data:`MAX_PER_TYPE`
    (the most confident entries first; the last one kept is cut down to fit). The chair kind is the
    one with the most confidence summed over the calls."""
    entries = [{**o, "wall_id": wid} for wid, objs in per_wall for o in objs]
    out: list[dict] = []
    for t in EQUIPMENT_TYPES:
        mine = sorted((e for e in entries if e["type"] == t), key=lambda e: -e["confidence"])
        if not mine:
            continue
        if t in ROOM_SINGLETONS:
            mine = [{**mine[0], "count": max(e["count"] for e in mine)}]
        left = MAX_PER_TYPE[t]
        for e in mine:
            if left <= 0:
                break
            out.append({**e, "count": min(e["count"], left)})
            left -= out[-1]["count"]
    score: dict[str, float] = {}
    for kind, conf in chair_votes:
        if kind in CHAIR_KINDS and kind != "none":
            score[kind] = score.get(kind, 0.0) + max(conf, 0.01)
    chair = max(score, key=lambda k: score[k]) if score else None
    return out, chair


# ── table rows ────────────────────────────────────────────────────────────────
def _axis(o: dict) -> tuple[float, float, float, float]:
    """(ux, uy, long side, short side): the table's long axis as a unit vector and its sides."""
    w, d = max(_num(o.get("width")), 0.0), max(_num(o.get("depth")), 0.0)
    r = _num(o.get("rotation"))
    if w >= d:
        return math.cos(r), math.sin(r), w, d
    return -math.sin(r), math.cos(r), d, w


def _row_table(o: dict) -> bool:
    if o.get("category") != "table" or _num(o.get("height")) < ROW_MIN_H:
        return False
    sub = o.get("subtype")
    attrs = o.get("attributes") if isinstance(o.get("attributes"), list) else []
    return sub not in ("round_table", "coffee_table", "l_table") and not any(
        a in ("TableShapeType.circularElliptic", "TableShapeType.lShaped", "TableType.coffee") for a in attrs)


def _joins(a: dict, b: dict) -> bool:
    ax, ay, al, ad = _axis(a)
    bx, by, bl, bd = _axis(b)
    if abs(ax * bx + ay * by) < math.cos(math.radians(ROW_ANGLE_DEG)):
        return False
    if abs(_num(a.get("height")) - _num(b.get("height"))) > ROW_HEIGHT_M or abs(ad - bd) > ROW_DEPTH_M:
        return False
    ux, uy = (ax, ay) if al >= bl else (bx, by)
    dx, dy = _num(b.get("x")) - _num(a.get("x")), _num(b.get("y")) - _num(a.get("y"))
    along, across = dx * ux + dy * uy, -dx * uy + dy * ux
    gap = abs(along) - (al + bl) / 2
    return abs(across) <= ROW_LATERAL_M and gap <= ROW_GAP_M


def merge_table_rows(objects: list[dict]) -> list[dict]:
    """*objects* with collinear, touching desk-height tables joined into one table per row.

    Every returned object carries ``_index``: its index in *objects* (a joined row: its longest
    table's), so a match still names the scan object it came from; a joined row also carries
    ``merged_from``, all its tables' indexes, ascending. The row is the members' extent along the
    longest table's axis, as deep as its deepest table, as high as its highest; RoomPlan's table type
    (dining, coffee) of its longest piece is dropped, the row is a row of desks. Other objects pass
    through unchanged and in order; a row sits where its longest table was."""
    tables = [i for i, o in enumerate(objects) if isinstance(o, dict) and _row_table(o)]
    parent = {i: i for i in tables}

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for k, i in enumerate(tables):
        for j in tables[k + 1:]:
            if _joins(objects[i], objects[j]):
                parent[find(j)] = find(i)
    groups: dict[int, list[int]] = {}
    for i in tables:
        groups.setdefault(find(i), []).append(i)

    rows: dict[int, dict] = {}   # lead index -> joined row
    absorbed: set[int] = set()
    for members in groups.values():
        if len(members) < 2:
            continue
        lead = max(members, key=lambda i: _axis(objects[i])[2])
        ux, uy, _, _ = _axis(objects[lead])
        ox, oy = _num(objects[lead].get("x")), _num(objects[lead].get("y"))
        lo, hi, across_w, total, depth, height = math.inf, -math.inf, 0.0, 0.0, 0.0, 0.0
        for i in members:
            o = objects[i]
            _, _, ln, dp = _axis(o)
            dx, dy = _num(o.get("x")) - ox, _num(o.get("y")) - oy
            along, across = dx * ux + dy * uy, -dx * uy + dy * ux
            lo, hi = min(lo, along - ln / 2), max(hi, along + ln / 2)
            across_w += across * ln
            total += ln
            depth, height = max(depth, dp), max(height, _num(o.get("height")))
        if hi - lo > ROW_MAX_LEN:
            continue
        mid, off = (lo + hi) / 2, across_w / total if total else 0.0
        best_conf = min((objects[i].get("confidence") for i in members),
                        key=lambda c: {"high": 0, "medium": 1, "low": 2}.get(str(c), 1))
        rows[lead] = {
            **objects[lead], "_index": lead, "merged_from": sorted(members),
            "x": round(ox + ux * mid - uy * off, 4), "y": round(oy + uy * mid + ux * off, 4),
            "width": round(hi - lo, 4), "depth": round(depth, 4), "height": round(height, 4),
            "rotation": round(math.atan2(uy, ux), 6), "confidence": best_conf,
        }
        rows[lead].pop("glb_path", None)
        rows[lead].pop("usdz_path", None)
        # A row of desks: not the «dining table» RoomPlan may have called its longest piece.
        rows[lead].pop("subtype", None)
        rows[lead]["attributes"] = [a for a in (objects[lead].get("attributes") or [])
                                    if isinstance(a, str) and not a.startswith("TableType.")]
        absorbed.update(i for i in members if i != lead)
    out: list[dict] = []
    for i, o in enumerate(objects):
        if i in absorbed:
            continue
        out.append(rows[i] if i in rows else {**o, "_index": i} if isinstance(o, dict) else o)
    return out


# ── chairs ────────────────────────────────────────────────────────────────────
#: Room types (rooms.room_type, read only) whose chairs are office or visitor chairs, not dining chairs.
WORK_ROOM_TYPES = ("ofis", "sinf", "kabinet")
_CHAIR_SUBTYPE = {"office": "office_chair", "visitor": "visitor_chair"}


def apply_chair_kind(objects: list[dict], chair_kind: str | None, room_type: str | None) -> list[dict]:
    """*objects* with a chair RoomPlan read as a dining chair (or gave no type) re-typed.

    The vision model's room-wide answer wins (office -> office chair, visitor -> visitor chair,
    dining -> left alone). With no answer, a work room (:data:`WORK_ROOM_TYPES`) or a room with a
    joined desk row makes them visitor chairs: a four-legged chair at a desk row is not a dining
    chair. A swivel chair (RoomPlan's own office chair) and a stool are never changed. The new
    subtype goes into ``subtype_override``; the RoomPlan attributes stay as they came."""
    target = _CHAIR_SUBTYPE.get(chair_kind or "")
    if target is None and chair_kind != "dining":
        desk_row = any(isinstance(o, dict) and o.get("merged_from") for o in objects)
        if room_type in WORK_ROOM_TYPES or desk_row:
            target = "visitor_chair"
    if target is None:
        return objects
    out = []
    for o in objects:
        if isinstance(o, dict) and o.get("category") == "chair":
            attrs = o.get("attributes") if isinstance(o.get("attributes"), list) else []
            told = {a for a in attrs if a.startswith("ChairType.")} - {"ChairType.unidentified"}
            if (not told or told == {"ChairType.dining"}) and o.get("subtype") in (None, "dining_chair"):
                # Four fixed legs are no swivel chair (office 24fffda9: the model's «office» made
                # the conference table's wooden chairs office chairs): a visitor chair at most.
                four = "ChairLegType.four" in attrs
                o = {**o, "subtype_override": "visitor_chair" if four and target == "office_chair" else target}
        out.append(o)
    return out


# ── boxes ─────────────────────────────────────────────────────────────────────
def _seats(row: dict, chairs: list[dict]) -> int:
    """The chairs within :data:`SEAT_NEAR_M` of the row's footprint, else one per
    :data:`SEAT_PITCH_M` of its length (RoomPlan may have lost the chairs)."""
    ux, uy, ln, dp = _axis(row)
    near = 0
    for c in chairs:
        dx, dy = _num(c.get("x")) - _num(row.get("x")), _num(c.get("y")) - _num(row.get("y"))
        a, b = dx * ux + dy * uy, -dx * uy + dy * ux
        if math.hypot(max(abs(a) - ln / 2, 0.0), max(abs(b) - dp / 2, 0.0)) <= SEAT_NEAR_M:
            near += 1
    return near or max(1, int(ln / SEAT_PITCH_M))


def _fill_rows(rows: list[dict], on_rows: dict[int, dict[str, int]], entries: list[dict],
               objects: list[dict], moved: frozenset[int] = frozenset()) -> None:
    """Raise the desk monitors on the rows to one a seat, in place (see :data:`SEAT_NEAR_M`).

    Only once the model saw at least one monitor on a desk. A row the model's monitors landed on
    gets ``max(its count, seats)``; in a room with :data:`FILL_MIN_ROWS` long rows every long row
    is filled, the rows no frame showed too. A home's one dining table stays as it was. The usual
    one-per-:data:`MONITOR_PITCH_M` cap still applies when the boxes are laid out."""
    if not any(e.get("type") == "monitor" and e.get("mount") == "desk" for e in entries):
        return
    long_rows = [ri for ri, o in enumerate(rows) if _axis(o)[2] >= FILL_ROW_MIN_M]
    targets = set(long_rows) if len(long_rows) >= FILL_MIN_ROWS else set()
    # A row the monitors were only moved onto (their spot was inside the bookcase) keeps the count
    # seen: one meeting table with 9 chairs is not 9 workplaces (office 24fffda9).
    targets |= {ri for ri, slot in on_rows.items()
                if "monitor:desk" in slot and ri in long_rows and ri not in moved}
    chairs = [o for o in objects if isinstance(o, dict) and o.get("category") == "chair"]
    for ri in targets:
        slot = on_rows.setdefault(ri, {})
        slot["monitor:desk"] = max(slot.get("monitor:desk", 0), _seats(rows[ri], chairs))


#: A sill higher than this (m) has the radiator under it, this far below it (m).
RADIATOR_LOW_SILL_M = 0.3
RADIATOR_SILL_GAP_M = 0.05


def _window_under(geometry: dict | None, wall: dict, x: float, y: float) -> tuple[float, float, float] | None:
    """The centre (room-centred metres) and sill of the window on *wall* nearest to (x, y), if any.
    An element's ``position`` is its centre as a fraction of the wall, growing along ``dir``."""
    src = next((w for w in ((geometry or {}).get("walls") or [])
                if isinstance(w, dict) and str(w.get("id")) == wall["id"]), None)
    best, best_d = None, math.inf
    for el in (src or {}).get("elements") or []:
        if not isinstance(el, dict) or el.get("type") != "deraza":
            continue
        t = (_num(el.get("position"), 0.5) - 0.5) * wall["length"]
        cx, cy = wall["midX"] + wall["dirX"] * t, wall["midZ"] + wall["dirZ"] * t
        d = math.hypot(cx - x, cy - y)
        if d < best_d:
            best, best_d = (cx, cy, _num(el.get("sill_height"), 0.0)), d
    return best


#: Scanned furniture a desk can't stand inside (a desk item's spot there is on a table elsewhere).
_BLOCKING = ("storage", "sofa", "bed", "refrigerator", "stove", "washer", "bathtub", "toilet", "sink")


def _box_distance(o: dict, x: float, y: float) -> float:
    """Distance from (x, y) to the footprint of the scanned object *o* (0 inside)."""
    ux, uy, ln, dp = _axis(o)
    dx, dy = x - _num(o.get("x")), y - _num(o.get("y"))
    a, c = dx * ux + dy * uy, -dx * uy + dy * ux
    return math.hypot(max(abs(a) - ln / 2, 0.0), max(abs(c) - dp / 2, 0.0))


def _inside_box(o: dict, x: float, y: float) -> bool:
    return _box_distance(o, x, y) <= 1e-9


def _box(t: str, x: float, y: float, rotation: float, elevation: float, wall_id: str | None,
         ceiling: float, size: tuple[float, float, float] | None = None) -> dict:
    w, d, h = size or SIZES[t]
    elevation = max(0.0, min(elevation, max(ceiling - h, 0.0)))
    return {"type": t, "label": EQUIPMENT_LABELS[t], "x": round(x, 3), "y": round(y, 3),
            "width": w, "depth": d, "height": h, "elevation": round(elevation, 3),
            "rotation": round(rotation, 4), "wall_id": wall_id}


def equipment_boxes(entries: list[dict], geometry: dict | None, objects: list[dict] | None,
                    ceiling_h: float | None) -> list[dict]:
    """One box per piece of equipment, in the scan frame, at most ``sum(MAX_PER_TYPE)``.

    *entries* are :func:`merge_extras` output (wall id, x = centre as a fraction of the wall from its
    left end seen facing it, mount, count). Wall items hang on that wall at ``height_m`` (or the
    type's usual height), *count* of them spread over ``spread`` of the wall. Desk and floor items
    stand ``off_wall_m`` out from that point of the wall: on the desk row there (*objects*, after
    :func:`merge_table_rows`), evenly along it, on top or under it; desk items with no row there go
    onto the nearest table when it is a meeting table within :data:`FAR_ROW_M` (or however far, when
    their spot is inside a bookcase); with no table at hand (RoomPlan missed the desk), on a desk-height line parallel to
    the wall, desk items on a plain ``desk`` box.
    A projector hangs halfway between its wall and the room's middle. Entries on an unknown wall are
    dropped."""
    verts = [(_num(v[0]), _num(v[1])) for v in ((geometry or {}).get("vertices") or []) if len(v) >= 2]
    walls = {w["id"]: w for w in _room_walls(geometry)}
    if not verts or not walls:
        return []
    mx, my = sum(v[0] for v in verts) / len(verts), sum(v[1] for v in verts) / len(verts)
    ceiling = _num(ceiling_h, 2.7) or 2.7
    rows = [o for o in (objects or []) if isinstance(o, dict) and _row_table(o)]
    # The scan's own TV is drawn from the scan (office 24fffda9, 2026-12-19: the wall calls put
    # one TV on two walls it was not on); the model's TVs are then not drawn again.
    scanned_tv = any(isinstance(o, dict) and o.get("category") == "television" for o in objects or [])
    # Where something stands no desk can be (the same office: 3 monitors and a PC "on a desk" 0.4 m
    # off the wall, inside the bookcase, while they stood on the conference table).
    standing = [o for o in (objects or []) if isinstance(o, dict) and o.get("category") in _BLOCKING]

    out: list[dict] = []
    on_rows: dict[int, dict[str, int]] = {}      # row -> type -> count
    moved: set[int] = set()                      # rows desk items were moved onto from far off
    for e in entries:
        w = walls.get(str(e.get("wall_id")))
        if w is None and e.get("mount") == "ceiling" and e.get("type") in EQUIPMENT_TYPES:
            # On no wall (a projector counted on the ceiling frames): over the room's middle.
            n = int(e.get("count") or 1)
            for k in range(n):
                out.append(_box(e["type"], mx + (k - (n - 1) / 2) * 1.0, my, 0.0,
                                ceiling - SIZES[e["type"]][2] - PROJECTOR_DROP_M, None, ceiling))
            continue
        if w is None or e.get("type") not in EQUIPMENT_TYPES or (e["type"] == "tv" and scanned_tv):
            continue
        t, n = e["type"], int(e.get("count") or 1)
        rx, ry = w["nz"], -w["nx"]               # the wall's "right" as seen facing it
        along = (_num(e.get("x"), 0.5) - 0.5) * w["length"]
        px, py = w["midX"] + rx * along + mx, w["midZ"] + ry * along + my
        rot = math.atan2(ry, rx)
        _, d, _ = SIZES[t]
        if e.get("mount") == "wall":
            elev = _num(e.get("height_m"), DEFAULT_WALL_ELEVATION[t])
            if t == "radiator" and n == 1:
                win = _window_under(geometry, w, px - mx, py - my)
                if win is not None:  # a radiator hangs under the window of its wall
                    px, py = win[0] + mx, win[1] + my
                    elev = min(elev, max(0.0, win[2] - SIZES[t][2] - RADIATOR_SILL_GAP_M)) \
                        if win[2] > RADIATOR_LOW_SILL_M else elev
            span = min(_num(e.get("spread"), 0.0) * w["length"], w["length"]) if n > 1 else 0.0
            span = max(span, min(n * SIZES[t][0] * 1.1, w["length"])) if n > 1 else 0.0
            for k in range(n):
                s = (k + 0.5) / n - 0.5 if n > 1 else 0.0
                out.append(_box(t, px + rx * s * span + w["nx"] * d / 2, py + ry * s * span + w["nz"] * d / 2,
                                rot, elev, w["id"], ceiling))
            continue
        if e.get("mount") == "ceiling":
            cx, cy = (px + mx) / 2, (py + my) / 2
            for k in range(n):
                s = (k - (n - 1) / 2) * 1.0
                out.append(_box(t, cx + rx * s, cy + ry * s, rot, ceiling - SIZES[t][2] - PROJECTOR_DROP_M,
                                None, ceiling))
            continue
        # desk / floor: off the wall by off_wall_m, onto a desk row there if RoomPlan found one
        off = _num(e.get("off_wall_m"), DESK_OFF_WALL_M)
        px, py = px + w["nx"] * off, py + w["nz"] * off
        best, best_d = None, NEAR_ROW_M
        for ri, o in enumerate(rows):
            ux, uy, ln, dp = _axis(o)
            dx, dy = px - _num(o.get("x")), py - _num(o.get("y"))
            a, c = dx * ux + dy * uy, -dx * uy + dy * ux
            dist = math.hypot(max(abs(a) - ln / 2, 0.0), max(abs(c) - dp / 2, 0.0))
            if dist < best_d:
                best, best_d = ri, dist
        if best is None and e.get("mount") == "desk" and rows:
            near = min(range(len(rows)), key=lambda ri: _box_distance(rows[ri], px, py))
            meeting = _axis(rows[near])[3] >= MEETING_TABLE_DEPTH_M \
                and _box_distance(rows[near], px, py) <= FAR_ROW_M
            if meeting or any(_inside_box(o, px, py) for o in standing):
                best = near
                moved.add(best)
        if best is not None:
            slot = on_rows.setdefault(best, {})
            slot[f"{t}:{e.get('mount')}"] = slot.get(f"{t}:{e.get('mount')}", 0) + n
            continue
        elev = DESK_H_DEFAULT if e.get("mount") == "desk" else 0.0
        span = min(n * MONITOR_PITCH_M, w["length"] * 0.9)
        if e.get("mount") == "desk":  # RoomPlan missed the desk they stand on: draw a plain one
            out.append(_box("desk", px, py, rot, 0.0, w["id"], ceiling,
                            (round(span + DESK_MARGIN_M, 3), DESK_DEPTH_M, DESK_H_DEFAULT)))
        for k in range(n):
            s = (k + 0.5) / n - 0.5
            out.append(_box(t, px + rx * s * span, py + ry * s * span, rot, elev, w["id"], ceiling))
    _fill_rows(rows, on_rows, entries, objects or [], frozenset(moved))
    for ri, slot in on_rows.items():
        o = rows[ri]
        ux, uy, ln, _ = _axis(o)
        top = _num(o.get("height"), DESK_H_DEFAULT)
        for key, n in slot.items():
            t, mount = key.split(":")
            n = min(n, max(1, int(ln / MONITOR_PITCH_M)))
            for k in range(n):
                s = ((k + 0.5) / n - 0.5) * ln
                out.append(_box(t, _num(o.get("x")) + ux * s, _num(o.get("y")) + uy * s,
                                math.atan2(uy, ux), top if mount == "desk" else 0.0, None, ceiling))
    cap: dict[str, int] = {}
    kept = []
    for b in out:
        cap[b["type"]] = cap.get(b["type"], 0) + 1
        if cap[b["type"]] <= MAX_PER_TYPE[b["type"]]:
            kept.append(b)
    return kept
