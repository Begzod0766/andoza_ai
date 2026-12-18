"""Sanity checks on a scan's result (room_scan.checks): pure, no database.

The real living room f6bae692 (2026-12-18): a curtain hung to the ceiling came back as a 2.53 × 2.34 m
window from the floor, and marble-look wallpaper as tile on one wall.
"""
import copy
import json
from pathlib import Path

import pytest

from app.services.room_scan_checks import (
    DRY_ROOM_TYPES,
    GUARDED_CONFIDENCE,
    finish_checks,
    guard_finish,
    merge_checks,
    opening_checks,
)

FIX = json.loads((Path(__file__).parent / "fixtures" / "room_scan_f6bae692.json").read_text())
GEOM = FIX["geometry"]
FINISH = FIX["room_scan"]["finish_analysis"]


def _geom(*elements, length=4.0):
    return {"walls": [{"id": "0", "length": length, "elements": list(elements)}]}


def _window(width=1.4, height=1.5, sill=0.85, **kw):
    return {"id": "w1", "type": "deraza", "width": width, "height": height, "sill_height": sill, **kw}


def test_real_scan_curtain_is_flagged_as_unconfirmed_window():
    checks = opening_checks(GEOM, FIX["ceiling_h"])
    assert len(checks) == 1
    c = checks[0]
    assert c["code"] == "window_floor_to_ceiling"
    assert c["status"] == "unconfirmed" and c["stage"] == "geometry"
    assert c["hint"] == "curtain_or_balcony_door"
    assert c["target"] == {"type": "opening", "wall_id": "1",
                           "element_id": "1d32be7e-0da2-4978-847f-741a74fbe340", "kind": "deraza"}
    assert c["values"] == {"width_m": 2.533, "height_m": 2.344, "sill_m": 0.0, "ceiling_m": 2.51}
    assert "Parda" in c["message"]
    json.dumps(checks)  # stored in JSONB


def test_ordinary_window_and_door_are_not_flagged():
    door = {"id": "d", "type": "eshik", "width": 0.9, "height": 2.05, "sill_height": 0.0}
    assert opening_checks(_geom(_window(), door), 2.7) == []


@pytest.mark.parametrize("height,ceiling,flagged", [
    (2.25, 3.2, True),    # taller than 2.2 m from the floor
    (2.15, 3.2, False),   # a tall French window well under a high ceiling
    (2.15, 2.4, True),    # within 0.3 m of the ceiling
    (1.9, 2.7, False),
])
def test_floor_window_height_rule(height, ceiling, flagged):
    assert bool(opening_checks(_geom(_window(height=height, sill=0.0)), ceiling)) is flagged


def test_window_with_a_sill_is_never_flagged():
    assert opening_checks(_geom(_window(height=2.3, sill=0.3)), 2.7) == []


def test_junk_geometry_gives_no_checks():
    assert opening_checks(None, 2.7) == []
    assert opening_checks({"walls": [None, {"id": "0", "elements": [None, {"type": "deraza"}]}]},
                          None) == []


def test_real_scan_tile_in_living_room_is_flagged():
    checks = finish_checks(FINISH, "mehmonxona")
    assert [c["code"] for c in checks] == ["tile_in_dry_room"]
    c = checks[0]
    assert c["stage"] == "finish" and c["status"] == "unconfirmed"
    assert c["target"] == {"type": "wall_finish", "wall_id": "2"}
    assert c["values"] == {"room_type": "mehmonxona", "kind": "tile", "tile_height_mm": 2500}
    assert "tekshir" in c["message"].lower()


@pytest.mark.parametrize("room_type", ["hammom", "oshxona", None, "living"])
def test_tile_is_normal_in_wet_or_unknown_rooms(room_type):
    assert finish_checks(FINISH, room_type) == []


def test_dry_room_types():
    assert DRY_ROOM_TYPES == {"mehmonxona", "yotoqxona", "bolalar", "kabinet", "ofis", "sinf"}


def test_guard_lowers_confidence_and_marks_the_wall():
    fa = copy.deepcopy(FINISH)
    out = guard_finish(fa, finish_checks(fa, "yotoqxona"))
    assert out["walls"]["2"]["unconfirmed"] is True
    assert out["walls"]["2"]["confidence"] == GUARDED_CONFIDENCE < 0.5
    assert "unconfirmed" not in out["walls"]["0"]
    assert out["walls"]["0"]["confidence"] == 0.9
    assert fa == FINISH  # the input is not changed


def test_guard_keeps_a_lower_confidence():
    fa = {"walls": {"2": {"kind": "tile", "color": "#FFFFFF", "confidence": 0.2}}}
    out = guard_finish(fa, finish_checks(fa, "mehmonxona"))
    assert out["walls"]["2"]["confidence"] == 0.2


def test_merge_replaces_only_its_own_stage():
    geo = opening_checks(GEOM, 2.51)
    fin = finish_checks(FINISH, "mehmonxona")
    both = merge_checks(geo, fin, "finish")
    assert [c["code"] for c in both] == ["window_floor_to_ceiling", "tile_in_dry_room"]
    # a new finish analysis with no tile clears the old finish check, keeps the window
    assert [c["code"] for c in merge_checks(both, [], "finish")] == ["window_floor_to_ceiling"]
    assert merge_checks(None, geo, "geometry") == geo
    assert merge_checks("junk", [], "geometry") == []
