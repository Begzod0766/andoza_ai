"""Make polygon rooms' stored wall lengths agree with their outline (one-off data fix, 2026-12-10).

    docker compose -f docker-compose.prod.yml exec -T api python scripts/room_wall_lengths_sync.py                     # dry run, every room
    docker compose -f docker-compose.prod.yml exec -T api python scripts/room_wall_lengths_sync.py --only <room id>    # dry run, one room
    docker compose -f docker-compose.prod.yml exec -T api python scripts/room_wall_lengths_sync.py --only <room id> --apply

The mobile app clamps every wall it sends to at least 0.51 m (andoza_ai_mobile
lib/utils/room_geometry_mapper.dart), and until this fix the server's own RoomPlan converter did
the same. A polygon room is drawn from its vertices, so a 0.25 m jog stored as 0.51 m disagreed with
what the studio drew: the perimeter, the wall area and the estimate read the clamped number. The
server now rewrites the lengths from the vertices whenever a room is saved
(RoomGeometry._normalize_polygon); this script does the same for rooms saved before.

Only `geometry.walls[i].length` and the derived `perimeter` / `net_wall_area` change. A room is
left alone when it is a legacy A/B/C/D rectangle (drawn from its lengths), when its wall and vertex
counts differ, or when no length is more than 5 mm off. Openings are stored as a 0..1 fraction of
their wall, so they stay where they are. The dry run prints the same lines and writes nothing;
--apply writes them in one transaction. Run twice, the second run finds nothing.

Only run with --apply after the owner has approved it (prod data).
"""
from __future__ import annotations

import argparse
import asyncio
import copy
import math
from dataclasses import dataclass

TOLERANCE_M = 0.005
# What the summary counts as a real mismatch (asked for by the orchestrator, 2026-12-10).
REPORT_M = 0.02
_MIN_WALL_M = 0.051


# Self-contained copies of app.schemas.room's edge_lengths / is_legacy_abcd, so
# the dry run also runs on a server whose code predates them
# (`... exec -T api python - < scripts/room_wall_lengths_sync.py`).
def is_legacy_abcd(walls: list) -> bool:
    return [w.get("id") for w in walls] == ["A", "B", "C", "D"]


def edge_lengths(vertices: list) -> list[float]:
    n = len(vertices)
    return [
        max(round(math.hypot(vertices[(i + 1) % n][0] - vertices[i][0],
                             vertices[(i + 1) % n][1] - vertices[i][1]), 3), _MIN_WALL_M)
        for i in range(n)
    ]


@dataclass(frozen=True)
class Fix:
    room_id: str
    name: str
    geometry: dict
    walls: list[tuple[str, float, float]]  # (wall id, stored, from the outline)
    max_diff_m: float
    perimeter: tuple[float | None, float]
    net_wall_area: tuple[float | None, float]


def plan_room(room_id: str, name: str, geometry: dict | None, ceiling_h: float | None,
              perimeter: float | None, net_wall_area: float | None) -> Fix | None:
    """The fix for one room, or None when it needs none."""
    if not geometry:
        return None
    walls = geometry.get("walls") or []
    verts = geometry.get("vertices")
    if not verts or len(verts) != len(walls) or len(walls) < 3 or is_legacy_abcd(walls):
        return None
    true = edge_lengths([tuple(v) for v in verts])
    changed = [
        (str(w.get("id")), float(w.get("length") or 0), t)
        for w, t in zip(walls, true)
        if abs(float(w.get("length") or 0) - t) > TOLERANCE_M
    ]
    if not changed:
        return None
    fixed = copy.deepcopy(geometry)
    for w, t in zip(fixed["walls"], true):
        w["length"] = t
    new_perimeter = round(sum(true), 2)
    h = float(ceiling_h or 0)
    openings = sum(
        float(e.get("width") or 0) * float(e.get("height") or 0)
        for w in fixed["walls"] for e in (w.get("elements") or [])
    )
    new_net = round(max(0.0, new_perimeter * h - openings), 2)
    return Fix(
        room_id=room_id, name=name, geometry=fixed, walls=changed,
        max_diff_m=max(abs(old - new) for _, old, new in changed),
        perimeter=(float(perimeter) if perimeter is not None else None, new_perimeter),
        net_wall_area=(float(net_wall_area) if net_wall_area is not None else None, new_net),
    )


def describe(fix: Fix, apply: bool) -> list[str]:
    lines = [f"{'WRITE' if apply else 'DRY  '} room {fix.room_id} {fix.name!r}: "
             f"max off {fix.max_diff_m:.3f} m, "
             f"perimeter {fix.perimeter[0]} -> {fix.perimeter[1]}, "
             f"net_wall_area {fix.net_wall_area[0]} -> {fix.net_wall_area[1]}"]
    for wall_id, old, new in fix.walls:
        lines.append(f"        wall {wall_id}: {old} -> {new}")
    return lines


async def main(apply: bool, only: str | None) -> None:
    from sqlalchemy import select, update

    from app.database import engine
    from app.models.room import Room

    async with engine.begin() as c:
        q = select(Room.id, Room.name, Room.geometry, Room.ceiling_h, Room.perimeter, Room.net_wall_area)
        if only:
            q = q.where(Room.id == only)
        rows = (await c.execute(q)).all()
        fixes = [f for r in rows if (f := plan_room(str(r.id), r.name, r.geometry, r.ceiling_h,
                                                     r.perimeter, r.net_wall_area))]
        for f in fixes:
            print("\n".join(describe(f, apply)))
            if apply:
                await c.execute(update(Room).where(Room.id == f.room_id).values(
                    geometry=f.geometry, perimeter=f.perimeter[1], net_wall_area=f.net_wall_area[1]))
        over = sum(1 for f in fixes if f.max_diff_m > REPORT_M)
        print(f"{over} room(s) with a wall length more than {REPORT_M * 100:.0f} cm off its vertices")
        print(f"{len(rows)} room(s) read, {len(fixes)} to fix"
              f"{' — written' if apply else ' (dry run, nothing written)'}")
        if not apply:
            await c.rollback()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="write the changes (default: dry run)")
    parser.add_argument("--only", help="one room id")
    args = parser.parse_args()
    asyncio.run(main(args.apply, args.only))
