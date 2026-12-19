"""A TV RoomPlan also reported as a window (office 24fffda9, 2026-12-19): pure, no database."""
import json
import math
from pathlib import Path

from app.services.room_scan_tv import tv_windows

FIX = json.loads((Path(__file__).parent / "fixtures" / "room_scan_24fffda9.json").read_text())
GEOM = FIX["geometry"]
OBJECTS = FIX["room_scan"]["objects"]
TV = next(o for o in OBJECTS if o["category"] == "television")


def test_the_office_tv_window_is_found_and_the_real_window_stays():
    # wall 1: 1.14 × 1.93 (sill 0.82, the radiator under it) and 1.667 × 1.499 (sill 1.28) = the TV
    assert tv_windows(GEOM, OBJECTS) == [("1", 1)]


def test_the_window_found_is_the_tv_sized_one():
    [(wid, j)] = tv_windows(GEOM, OBJECTS)
    el = next(w for w in GEOM["walls"] if w["id"] == wid)["elements"][j]
    assert el["type"] == "deraza" and round(el["width"], 3) == 1.667 and el["sill_height"] > 1.2


def test_no_tv_no_change():
    others = [o for o in OBJECTS if o["category"] != "television"]
    assert tv_windows(GEOM, others) == []


def test_a_window_of_another_width_is_a_window():
    tv = dict(TV, width=1.40)
    assert tv_windows(GEOM, [tv]) == []


def test_a_tv_far_from_the_wall_takes_no_window():
    # 1.5 m further into the room, along the wall's inward normal
    w = math.atan2(0.0 - 1.729, 3.157 - 0.0)  # wall 1 direction
    nx, ny = -math.sin(w), math.cos(w)
    tv = dict(TV, x=TV["x"] + nx * 1.5, y=TV["y"] + ny * 1.5)
    assert tv_windows(GEOM, [tv]) == []


def test_a_tv_across_the_wall_takes_no_window():
    tv = dict(TV, rotation=TV["rotation"] + math.pi / 2)  # facing along the wall
    assert tv_windows(GEOM, [tv]) == []


def test_one_tv_takes_one_window():
    g = json.loads(json.dumps(GEOM))
    twin = dict(g["walls"][1]["elements"][1], id="twin", position=0.35)
    g["walls"][1]["elements"].append(twin)
    assert len(tv_windows(g, OBJECTS)) == 1


def test_junk_never_raises():
    assert tv_windows({}, OBJECTS) == []
    assert tv_windows(GEOM, [{"category": "television"}]) == []
    assert tv_windows({"vertices": [[0, 0]], "walls": []}, OBJECTS) == []
