"""A TV RoomPlan also reported as a window (pure: no database, no I/O).

RoomPlan sees a big dark screen in front of the curtains as a ``television`` object and, often, as a
window of the same width as well: the office 24fffda9 (2026-12-19) got a 1.667 × 1.499 m "window"
(sill 1.28 m) beside its real one, the width of the 1.657 m TV standing 0.56 m in front of the wall.
The scan's own TV object is the evidence; the vision model's wall ids are not used (they put the TV
on two other walls).

Frames: ``geometry.vertices`` and the objects' ``x`` / ``y`` share the scan frame (metres, the
room's bbox-min corner at 0,0); wall ``i`` runs from vertex ``i`` to ``i + 1``; an element's
``position`` is its centre as a fraction of the wall from vertex ``i``; ``rotation`` is the angle of
an object's width axis.
"""
from __future__ import annotations

import math
from typing import Any

#: The TV's centre is at most this far in front of the wall (it stands on a stand or hangs on it) ...
MAX_OFF_WALL_M = 1.0
#: ... a little behind it is measurement noise ...
MIN_OFF_WALL_M = -0.2
#: ... with its width axis within this of the wall's direction.
PARALLEL_DEG = 15.0
#: The window is as wide as the TV within the larger of these.
WIDTH_TOL_M, WIDTH_TOL_SHARE = 0.06, 0.05
#: Its centre is no further along the wall from the TV's than this, or the TV's width.
MIN_ALONG_M = 1.0


def _num(v: Any) -> float | None:
    if isinstance(v, bool):
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def tv_windows(geometry: dict, objects: list[dict]) -> list[tuple[str, int]]:
    """``(wall id, element index)`` of each window that is a scanned TV: on the wall the TV stands
    against, as wide as the TV and beside it. One window per TV, the closest in width; never a door."""
    verts = (geometry or {}).get("vertices") if isinstance(geometry, dict) else None
    walls = (geometry or {}).get("walls") if isinstance(geometry, dict) else None
    if not isinstance(verts, list) or not isinstance(walls, list) or len(verts) < 3:
        return []
    try:
        pts = [(float(v[0]), float(v[1])) for v in verts]
    except (TypeError, ValueError, IndexError):
        return []
    n = len(pts)
    cx, cy = sum(p[0] for p in pts) / n, sum(p[1] for p in pts) / n
    taken: set[tuple[str, int]] = set()
    out: list[tuple[str, int]] = []
    for o in objects or []:
        if not isinstance(o, dict) or o.get("category") != "television":
            continue
        tx, ty, tw, rot = (_num(o.get(k)) for k in ("x", "y", "width", "rotation"))
        if tx is None or ty is None or not tw or tw <= 0 or rot is None:
            continue
        best: tuple[float, tuple[str, int]] | None = None
        for i, w in enumerate(walls[:n]):
            if not isinstance(w, dict):
                continue
            (x1, y1), (x2, y2) = pts[i], pts[(i + 1) % n]
            length = math.hypot(x2 - x1, y2 - y1)
            if length < 0.3:
                continue
            ux, uy = (x2 - x1) / length, (y2 - y1) / length
            # inward normal: the side the room's centre is on
            nx, ny = -uy, ux
            if (cx - x1) * nx + (cy - y1) * ny < 0:
                nx, ny = -nx, -ny
            off = (tx - x1) * nx + (ty - y1) * ny
            if not MIN_OFF_WALL_M <= off <= MAX_OFF_WALL_M:
                continue
            if abs(math.cos(rot) * ux + math.sin(rot) * uy) < math.cos(math.radians(PARALLEL_DEG)):
                continue
            along_tv = (tx - x1) * ux + (ty - y1) * uy
            if not -MIN_ALONG_M <= along_tv <= length + MIN_ALONG_M:
                continue
            for j, el in enumerate(w.get("elements") or []):
                if not isinstance(el, dict) or el.get("type") != "deraza":
                    continue
                ew, pos = _num(el.get("width")), _num(el.get("position"))
                if ew is None or pos is None:
                    continue
                dw = abs(ew - tw)
                if dw > max(WIDTH_TOL_M, WIDTH_TOL_SHARE * tw):
                    continue
                if abs(pos * length - along_tv) > max(MIN_ALONG_M, tw):
                    continue
                key = (str(w.get("id")), j)
                if key in taken:
                    continue
                if best is None or dw < best[0]:
                    best = (dw, key)
        if best is not None:
            taken.add(best[1])
            out.append(best[1])
    return out
