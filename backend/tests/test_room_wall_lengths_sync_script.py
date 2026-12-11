"""scripts/room_wall_lengths_sync.py — the dry-run data fix for rooms saved
with clamped wall lengths (prod 9fda9652, 2026-12-10)."""
import importlib.util
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
_SPEC = importlib.util.spec_from_file_location("room_wall_lengths_sync", SCRIPTS / "room_wall_lengths_sync.py")
script = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = script  # the dataclasses look their module up
_SPEC.loader.exec_module(script)

VERTS = [[0, 0], [4.64, 0], [4.22, 2.99], [1.82, 2.99], [1.82, 2.28], [1.57, 2.28], [1.57, 2.54], [0, 2.54]]
SENT = [4.64, 3.02, 2.4, 0.71, 0.51, 0.51, 1.57, 2.54]


def _geometry(lengths=SENT, ids=None, verts=VERTS):
    ids = ids or [str(i) for i in range(len(lengths))]
    return {"walls": [{"id": i, "length": l, "elements": []} for i, l in zip(ids, lengths)], "vertices": verts}


def test_the_reported_room_is_fixed():
    fix = script.plan_room("9fda9652", "Mening xonam", _geometry(), 2.51, 15.90, 39.91)
    assert fix is not None
    assert [w[0] for w in fix.walls] == ["4", "5"]
    assert fix.geometry["walls"][4]["length"] == pytest.approx(0.25)
    assert fix.geometry["walls"][5]["length"] == pytest.approx(0.26)
    assert fix.perimeter == (15.90, pytest.approx(15.39, abs=0.01))
    assert fix.net_wall_area[1] == pytest.approx(15.39 * 2.51, abs=0.05)


def test_the_original_geometry_is_not_touched():
    g = _geometry()
    script.plan_room("x", "x", g, 2.5, None, None)
    assert g["walls"][4]["length"] == 0.51


def test_a_second_run_finds_nothing():
    fix = script.plan_room("x", "x", _geometry(), 2.5, None, None)
    assert script.plan_room("x", "x", fix.geometry, 2.5, None, None) is None


def test_rooms_that_need_no_fix_are_skipped():
    assert script.plan_room("x", "x", None, 2.5, None, None) is None
    assert script.plan_room("x", "x", _geometry(lengths=[4, 3, 4, 3], ids=list("ABCD"),
                                                verts=[[0, 0], [4.2, 0], [4.2, 3], [0, 3]]), 2.5, None, None) is None
    assert script.plan_room("x", "x", _geometry(lengths=SENT[:7]), 2.5, None, None) is None


def test_the_dry_run_lines_say_nothing_is_written():
    fix = script.plan_room("9fda9652", "Mening xonam", _geometry(), 2.51, 15.90, 39.91)
    lines = script.describe(fix, apply=False)
    assert lines[0].startswith("DRY")
    assert any("wall 4: 0.51 -> 0.25" in l for l in lines)


def test_the_biggest_mismatch_is_reported():
    fix = script.plan_room("x", "x", _geometry(), 2.5, None, None)
    assert fix.max_diff_m == pytest.approx(0.26)
    assert fix.max_diff_m > script.REPORT_M


def test_the_scripts_lengths_match_the_schemas():
    from app.schemas.room import edge_lengths
    assert script.edge_lengths(VERTS) == edge_lengths([tuple(v) for v in VERTS])
