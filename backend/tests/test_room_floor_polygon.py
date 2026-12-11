"""RoomPlan's floor outline (iOS 17 `CapturedRoom.floors`) as `geometry.floor_polygon`.

The phone adds `floorPolygons` (world XZ, metres) to RoomPlan's JSON. The server
turns the largest one into a room-local outline in the frame of
`geometry.vertices`, keeps it only when it is a sane, simple polygon that lines
up with the walls, and takes the floor area (and so the ceiling's) from it.
Without one everything is exactly as before.
"""
from __future__ import annotations

import json
import math
import uuid
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

import app.routers.rooms as rooms_mod
from app.api.v1.deps import get_current_active_user
from app.database import get_db
from app.main import app
from app.models.room import Room
from app.schemas.room import RoomGeometry
from app.schemas.room_scan import CapturedRoom, ScanSurface, ScanTransform, Vec3, parse_captured_room
from app.services.floor_polygon import clean_floor_polygon, is_simple, lines_up
from app.services.room_geometry import compute_metrics
from app.services.room_scan_converter import _build_corners, convert_captured_room

_FLOOR_Y = -1.6
# An L-shaped room, world XZ (metres), offset from the origin like a real scan.
_L = [(1.0, 2.0), (6.0, 2.0), (6.0, 5.0), (3.5, 5.0), (3.5, 7.0), (1.0, 7.0)]
_L_AREA = 5.0 * 3.0 + 2.5 * 2.0  # 20 m²


def _wall(x0: float, z0: float, x1: float, z1: float, height: float = 2.6) -> ScanSurface:
    dx, dz = x1 - x0, z1 - z0
    length = math.hypot(dx, dz)
    ux, uz = dx / length, dz / length
    m = [ux, 0, uz, 0, 0, 1, 0, 0, -uz, 0, ux, 0,
         (x0 + x1) / 2, _FLOOR_Y + height / 2, (z0 + z1) / 2, 1]
    return ScanSurface(dimensions=Vec3(x=length, y=height, z=0.0),
                       transform=ScanTransform(m=[float(v) for v in m]))


def _walls(points, skip: tuple[int, ...] = ()) -> list[ScanSurface]:
    n = len(points)
    return [_wall(*points[i], *points[(i + 1) % n]) for i in range(n) if i not in skip]


def _area(poly) -> float:
    n = len(poly)
    return abs(sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1]
                   for i in range(n))) / 2.0


# ── parsing ───────────────────────────────────────────────────────────────

def test_parses_the_phones_floor_polygons():
    room = parse_captured_room({"walls": [], "floorPolygons": [[[0, 0], [4, 0], [4, 3], [0, 3]]]})
    assert room.floors == [[(0.0, 0.0), (4.0, 0.0), (4.0, 3.0), (0.0, 3.0)]]


def test_junk_floor_polygons_are_dropped():
    room = parse_captured_room({"floorPolygons": [
        [[0, 0], [1, 0]],               # two points
        "nope",
        [[0, 0], ["x", 1], [1, 1]],     # a bad number
        [[0, 0], [2, 0], [2, 2], [0, 2]],
    ]})
    assert room.floors == [[(0.0, 0.0), (2.0, 0.0), (2.0, 2.0), (0.0, 2.0)]]


def test_reads_apples_own_floors_when_the_phone_sent_none():
    # A floor surface whose local XY plane is turned flat (Rx(-90°)) and moved
    # to (2, -1.6, 3): local (x, y, 0) lands at world (2 + x, -1.6, 3 - y).
    m = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 2, -1.6, 3, 1]
    room = parse_captured_room({"floors": [{
        "dimensions": [4, 3, 0], "transform": m,
        "polygonCorners": [[-2, -1.5, 0], [2, -1.5, 0], [2, 1.5, 0], [-2, 1.5, 0]],
    }]})
    assert room.floors == [[(0.0, 4.5), (4.0, 4.5), (4.0, 1.5), (0.0, 1.5)]]


def test_no_floors_means_none():
    assert parse_captured_room({"walls": []}).floors == []


# ── the outline rules ─────────────────────────────────────────────────────

def test_a_bow_tie_is_not_simple():
    assert not is_simple([(0, 0), (2, 2), (2, 0), (0, 2)])
    assert is_simple([(0, 0), (2, 0), (2, 2), (0, 2)])


def test_clean_floor_polygon_rules():
    sq = [(0.0, 0.0), (4.0, 0.0), (4.0, 3.0), (0.0, 3.0)]
    assert clean_floor_polygon(sq) == sq
    # Clockwise comes back counter-clockwise (positive signed area).
    ccw = clean_floor_polygon(list(reversed(sq)))
    assert sum(ccw[i][0] * ccw[(i + 1) % 4][1] - ccw[(i + 1) % 4][0] * ccw[i][1] for i in range(4)) > 0
    assert clean_floor_polygon(sq[:2]) is None                               # < 3 points
    assert clean_floor_polygon([(0, 0), (2, 2), (2, 0), (0, 2)]) is None     # self-crossing
    assert clean_floor_polygon([(0, 0), (0.5, 0), (0.5, 0.5)]) is None       # a sliver, < 1 m²
    assert clean_floor_polygon([(0, 0), (40, 0), (40, 40), (0, 40)]) is None  # 1600 m²
    assert clean_floor_polygon([(0, 0), (math.nan, 0), (1, 1)]) is None
    many = [(5 + 3 * math.cos(t / 100 * 2 * math.pi), 5 + 3 * math.sin(t / 100 * 2 * math.pi))
            for t in range(100)]
    assert clean_floor_polygon(many) is None                                 # > 64 corners


def test_lines_up_compares_the_bounding_boxes():
    walls = [(0.0, 0.0), (4.0, 0.0), (4.0, 3.0), (0.0, 3.0)]
    assert lines_up([(0.1, -0.1), (4.2, 0), (4, 3.3), (0, 3)], walls)
    assert not lines_up([(3, 0), (7, 0), (7, 3), (3, 3)], walls)   # 3 m off


# ── conversion ────────────────────────────────────────────────────────────

def test_an_l_shaped_floor_is_kept_room_local_in_the_walls_frame():
    conv = convert_captured_room(CapturedRoom(walls=_walls(_L), floors=[list(_L)]))
    floor = conv.geometry.floor_polygon
    assert floor is not None and len(floor) == 6
    # Same origin as the vertices: the walls' bounding-box min corner.
    assert min(p[0] for p in floor) == pytest.approx(0.0, abs=0.06)
    assert min(p[1] for p in floor) == pytest.approx(0.0, abs=0.06)
    assert _area(floor) == pytest.approx(_L_AREA, abs=0.1)
    assert lines_up(floor, conv.geometry.vertices)


def test_the_largest_floor_is_used():
    small = [(1.0, 2.0), (2.0, 2.0), (2.0, 3.0), (1.0, 3.0)]
    conv = convert_captured_room(CapturedRoom(walls=_walls(_L), floors=[small, list(_L)]))
    assert _area(conv.geometry.floor_polygon) == pytest.approx(_L_AREA, abs=0.1)


def test_a_floor_that_does_not_line_up_with_the_walls_is_dropped():
    away = [(x + 5.0, z) for x, z in _L]
    conv = convert_captured_room(CapturedRoom(walls=_walls(_L), floors=[away]))
    assert conv.geometry.floor_polygon is None


def test_without_floors_the_geometry_is_stored_exactly_as_before():
    conv = convert_captured_room(CapturedRoom(walls=_walls(_L)))
    assert conv.geometry.floor_polygon is None
    assert "floor_polygon" not in conv.geometry.model_dump()


def test_a_missed_wall_no_longer_costs_the_floor_area():
    # The two walls meeting at the L's inner corner missed: that corner is
    # never traced and the outline closes as a 22.5 m² trapezoid. The floor
    # RoomPlan measured still knows the real 20 m².
    walls = _walls(_L, skip=(2, 3))
    without = convert_captured_room(CapturedRoom(walls=walls))
    with_floor = convert_captured_room(CapturedRoom(walls=walls, floors=[list(_L)]))
    assert abs(compute_metrics(without.geometry, 2.6)["floor_area"] - _L_AREA) > 0.5
    assert compute_metrics(with_floor.geometry, 2.6)["floor_area"] == pytest.approx(_L_AREA, abs=0.1)


def test_raw_capture_keeps_the_floors():
    conv = convert_captured_room(CapturedRoom(walls=_walls(_L), floors=[list(_L)]))
    assert conv.raw["captured"]["floors"][0][0] == [1.0, 2.0]
    assert "floors" not in convert_captured_room(CapturedRoom(walls=_walls(_L))).raw["captured"]


# ── geometry schema + metrics ─────────────────────────────────────────────

def _poly_geometry(vertices, floor=None) -> dict:
    n = len(vertices)
    return {
        "walls": [{"id": str(i), "length": math.dist(vertices[i], vertices[(i + 1) % n]), "elements": []}
                  for i in range(n)],
        "vertices": [list(v) for v in vertices],
        **({"floor_polygon": [list(p) for p in floor]} if floor is not None else {}),
    }


_RECT = [(0.0, 0.0), (5.0, 0.0), (5.0, 5.0), (0.0, 5.0)]
_L_LOCAL = [(0.0, 0.0), (5.0, 0.0), (5.0, 3.0), (2.5, 3.0), (2.5, 5.0), (0.0, 5.0)]


def test_floor_area_comes_from_the_floor_polygon():
    g = RoomGeometry(**_poly_geometry(_RECT, _L_LOCAL))
    assert compute_metrics(g, 2.7)["floor_area"] == pytest.approx(20.0)
    assert compute_metrics(RoomGeometry(**_poly_geometry(_RECT)), 2.7)["floor_area"] == pytest.approx(25.0)


def test_a_bad_floor_polygon_is_dropped_not_refused():
    g = RoomGeometry(**_poly_geometry(_RECT, [(0, 0), (5, 5), (5, 0), (0, 5)]))
    assert g.floor_polygon is None
    g = RoomGeometry(**_poly_geometry(_RECT, [(x + 4, z) for x, z in _L_LOCAL]))
    assert g.floor_polygon is None


def test_a_rectangle_room_by_wall_lengths_keeps_working():
    g = RoomGeometry(walls=[{"id": k, "length": 4.0 if k in "AC" else 3.0} for k in "ABCD"])
    assert g.floor_polygon is None
    assert "floor_polygon" not in g.model_dump()


# ── routes ────────────────────────────────────────────────────────────────

def _user():
    u = MagicMock()
    u.id = uuid.uuid4()
    u.is_active = True
    u.is_admin = False
    return u


def _room(geometry: dict) -> Room:
    return Room(
        id=uuid.uuid4(), apartment_id=uuid.uuid4(), name="Xona", ceiling_h=2.7,
        geometry=geometry, surfaces=None, furniture_layout=[], state=None, room_scan=None,
        floor_area=0.0, net_wall_area=0.0, perimeter=0.0, openings_count=0,
        updated_at=datetime.now(timezone.utc), deleted=False,
    )


class _Result:
    def __init__(self, room):
        self._room = room

    def scalar_one_or_none(self):
        return self._room


@pytest.fixture
def client_for(monkeypatch):
    def make(room: Room) -> TestClient:
        db = AsyncMock()
        db.execute = AsyncMock(return_value=_Result(room))
        db.flush = AsyncMock()

        async def _get_db_override():
            yield db

        app.dependency_overrides[get_current_active_user] = _user
        app.dependency_overrides[get_db] = _get_db_override
        monkeypatch.setattr(rooms_mod, "upload_file", AsyncMock(return_value="stored"))
        return TestClient(app)

    yield make
    app.dependency_overrides.clear()


_FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "captured_room_sample.json").read_text())


def test_scan_upload_stores_the_floor_polygon(client_for):
    room = _room({"walls": [{"id": "A", "length": 3.0, "elements": []}]})
    client = client_for(room)
    raw = dict(_FIXTURE)
    # A floor outline exactly on the traced walls, in world coordinates.
    world = _build_corners(parse_captured_room(_FIXTURE).walls)
    raw["floorPolygons"] = [[[x, z] for x, z in world]]
    resp = client.post(f"/api/v1/rooms/{room.id}/room-scan", data={"room_json": json.dumps(raw)},
                       files={"usdz": ("scan.usdz", b"PK\x03\x04" + b"\x00" * 64, "model/vnd.usdz+zip")})
    assert resp.status_code == 200, resp.text
    floor = resp.json()["geometry"]["floor_polygon"]
    assert floor is not None and len(floor) >= 4
    assert resp.json()["floor_area"] == pytest.approx(_area(floor), abs=0.01)


def test_patch_without_floor_polygon_keeps_it_while_the_outline_is_unchanged(client_for):
    room = _room(_poly_geometry(_RECT, _L_LOCAL))
    client = client_for(room)
    body = _poly_geometry(_RECT)                       # e.g. a door added, same outline
    body["walls"][0]["elements"] = [{"type": "eshik", "width": 0.9, "height": 2.0, "position": 0.5}]
    resp = client.patch(f"/api/v1/rooms/{room.id}", json={"geometry": body})
    assert resp.status_code == 200, resp.text
    assert resp.json()["geometry"]["floor_polygon"] is not None
    assert resp.json()["floor_area"] == pytest.approx(20.0)


def test_patch_that_moves_the_outline_drops_the_floor_polygon(client_for):
    room = _room(_poly_geometry(_RECT, _L_LOCAL))
    client = client_for(room)
    bigger = [(0.0, 0.0), (6.0, 0.0), (6.0, 5.0), (0.0, 5.0)]
    resp = client.patch(f"/api/v1/rooms/{room.id}", json={"geometry": _poly_geometry(bigger)})
    assert resp.status_code == 200, resp.text
    assert resp.json()["geometry"].get("floor_polygon") is None
    assert resp.json()["floor_area"] == pytest.approx(30.0)


def test_patch_may_send_the_floor_polygon_itself(client_for):
    room = _room(_poly_geometry(_RECT))
    client = client_for(room)
    resp = client.patch(f"/api/v1/rooms/{room.id}", json={"geometry": _poly_geometry(_RECT, _L_LOCAL)})
    assert resp.status_code == 200, resp.text
    assert resp.json()["floor_area"] == pytest.approx(20.0)


def test_changing_a_wall_drops_the_floor_polygon(client_for):
    room = _room(_poly_geometry(_RECT, _L_LOCAL))
    client = client_for(room)
    resp = client.patch(f"/api/v1/rooms/{room.id}/walls/0", json={"length": 4.0})
    assert resp.status_code == 200, resp.text
    assert room.geometry.get("floor_polygon") is None
