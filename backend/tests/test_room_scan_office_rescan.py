"""The office 24fffda9 scanned again as daa356c3 (2026-12-19 14:25 UTC, after #601): the curtain read as a
3.35 m window, a cornice read as a two-level ceiling, 4 of 9+ spots, desks drawn along a wall while the
computers stood on the conference table. Pure where it can be; the vision model is a mock."""
from __future__ import annotations

import copy
import json
import math
import os

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests-only-32chars!!")
os.environ.setdefault("AI_FEATURES_ENABLED", "true")
os.environ.setdefault("ANTHROPIC_API_KEY", "test-key")

from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fakeredis.aioredis import FakeRedis as AsyncFakeRedis

from app.services import room_finish as rf
from app.services.llm import LLMMessage, ToolUseBlock
from app.services.room_scan_checks import (
    opening_checks,
    refine_window_guess,
    window_sill_checks,
)
from app.services.room_scan_extras import equipment_boxes, merge_table_rows

_DIR = Path(__file__).parent / "fixtures"
DA = json.loads((_DIR / "room_scan_daa356c3.json").read_text())
OF = json.loads((_DIR / "room_scan_24fffda9.json").read_text())
F6 = json.loads((_DIR / "room_scan_f6bae692.json").read_text())


# ── 1. the curtain read as a window ─────────────────────────────────────────────────────────
def test_the_curtain_wide_window_is_flagged_for_the_owner():
    [c] = opening_checks(DA["geometry"], DA["ceiling_h"])
    assert c["code"] == "window_floor_to_ceiling" and c["status"] == "unconfirmed"
    assert c["target"]["wall_id"] == "1" and c["hint"] == "curtain"
    assert set(c["values"]["reasons"]) == {"wall_wide", "reaches_ceiling"}
    assert c["values"]["width_m"] == pytest.approx(3.35, abs=0.01)
    assert c["values"]["wall_m"] == pytest.approx(3.599, abs=0.01)
    assert "Parda" in c["message"]
    g = c["values"]["window_guess"]   # the real window behind the curtain: narrower, a normal sill
    assert g["width_m"] < 2.0 and 0.7 <= g["sill_m"] <= 0.95
    assert g["sill_m"] + g["height_m"] <= DA["ceiling_h"] - 0.2


def test_the_first_office_scan_and_ordinary_windows_are_not_flagged():
    assert opening_checks(OF["geometry"], OF["ceiling_h"]) == []   # 1.14 m window, 1.67 m TV
    ordinary = {"walls": [{"id": "0", "length": 4.0, "elements": [
        {"id": "w", "type": "deraza", "width": 1.5, "height": 1.5, "sill_height": 0.85}]}]}
    assert opening_checks(ordinary, 2.8) == []
    # a narrow window whose top is just under the ceiling is a real window (24fffda9: 0.07 m gap)
    tall = {"walls": [{"id": "0", "length": 4.0, "elements": [
        {"id": "w", "type": "deraza", "width": 1.2, "height": 1.95, "sill_height": 0.8}]}]}
    assert opening_checks(tall, 2.8) == []


def test_a_window_as_wide_as_its_wall_alone_is_enough():
    wide = {"walls": [{"id": "0", "length": 3.0, "elements": [
        {"id": "w", "type": "deraza", "width": 2.6, "height": 1.4, "sill_height": 0.9}]}]}
    [c] = opening_checks(wide, 2.8)
    assert c["values"]["reasons"] == ["wall_wide"] and c["hint"] == "curtain"


def test_the_floor_to_ceiling_curtain_keeps_its_old_check():
    [c] = opening_checks(F6["geometry"], F6["ceiling_h"])
    assert c["hint"] == "curtain_or_balcony_door" and "window_guess" not in c["values"]


def _radiator(wall_id="1", elevation=0.0, height=0.55):
    return {"type": "radiator", "x": 6.8, "y": 4.6, "width": 0.8, "depth": 0.1, "height": height,
            "elevation": elevation, "rotation": 2.33, "wall_id": wall_id, "label": "Radiator"}


def test_the_radiator_under_the_window_lowers_the_guessed_sill():
    geo = opening_checks(DA["geometry"], DA["ceiling_h"])
    before = copy.deepcopy(geo)
    [c] = refine_window_guess(geo, {"equipment": [_radiator(height=0.6)]}, DA["geometry"], DA["ceiling_h"])
    assert c["values"]["radiator_top_m"] == pytest.approx(0.6)
    assert c["values"]["window_guess"]["sill_m"] == pytest.approx(0.8)   # the usual sill
    # a tall radiator: the sill just above it
    [c] = refine_window_guess(geo, {"equipment": [_radiator(elevation=0.1, height=0.8)]},
                              DA["geometry"], DA["ceiling_h"])
    assert c["values"]["window_guess"]["sill_m"] == pytest.approx(1.0)
    assert geo == before  # the input is not changed
    # no radiator: the guess stays
    assert refine_window_guess(geo, {"equipment": []}, DA["geometry"], DA["ceiling_h"]) == geo


def test_a_sill_far_above_the_radiator_is_its_own_check_when_nothing_flagged_the_window():
    geom = {"walls": [{"id": "1", "length": 4.0, "elements": [
        {"id": "w", "type": "deraza", "width": 1.4, "height": 1.4, "sill_height": 1.2}]}]}
    [c] = window_sill_checks({"equipment": [_radiator()]}, geom, 2.8, [])
    assert c["stage"] == "finish" and c["code"] == "window_floor_to_ceiling"
    assert c["values"]["reasons"] == ["sill_above_radiator"]
    assert c["values"]["window_guess"]["sill_m"] == pytest.approx(0.8)
    # an ordinary sill just above the radiator: nothing
    geom["walls"][0]["elements"][0]["sill_height"] = 0.8
    assert window_sill_checks({"equipment": [_radiator()]}, geom, 2.8, []) == []


def test_no_second_check_for_a_window_already_flagged():
    geo = opening_checks(DA["geometry"], DA["ceiling_h"])
    assert window_sill_checks({"equipment": [_radiator()]}, DA["geometry"], DA["ceiling_h"], geo) == []


# ── 2. a cornice is not a second ceiling level ──────────────────────────────────────────────
def test_a_tiered_answer_with_no_step_is_one_level():
    ceiling = {"kind": "plain", "color": "#E1E1E1", "confidence": 0.8}
    assert rf.parse_surface_answer({"ceiling": {**ceiling, "tiered": True, "step_cm": 0}})[1]["tiered"] is False
    assert rf.parse_surface_answer({"ceiling": {**ceiling, "tiered": True, "step_cm": 3}})[1]["tiered"] is False
    assert rf.parse_surface_answer({"ceiling": {**ceiling, "tiered": True, "step_cm": 15}})[1]["tiered"] is True
    # an answer without step_cm is taken as it is
    assert rf.parse_surface_answer({"ceiling": {**ceiling, "tiered": True}})[1]["tiered"] is True
    assert "step_cm" not in rf.parse_surface_answer({"ceiling": {**ceiling, "tiered": True, "step_cm": 15}})[1]


def test_the_surfaces_call_is_told_a_cornice_is_not_a_tier():
    props = rf.SURFACES_TOOL["input_schema"]["properties"]["ceiling"]
    assert "step_cm" in props["required"]
    p = rf._SURFACES_PROMPT.lower()
    assert "cornice" in p and "tiered false" in p and "step_cm" in p


# ── 3. spots beyond the one ceiling frame ───────────────────────────────────────────────────
def test_the_floor_area_of_the_office():
    assert rf.floor_area(DA["geometry"]) == pytest.approx(24.5, abs=1.0)
    assert rf.floor_area({}) is None


@pytest.mark.parametrize("answer,want", [
    ({"spots": 4, "spot_grid": True, "spot_spacing_m": 1.5}, 1.5),
    ({"spots": 4, "spot_grid": False, "spot_spacing_m": 1.5}, None),
    ({"spots": 4, "spot_grid": True, "spot_spacing_m": 0}, None),
    ({"spots": 4, "spot_grid": True, "spot_spacing_m": "1.5"}, None),
    ({"spots": 4, "spot_grid": True}, None),
    (None, None),
])
def test_parse_spot_spacing(answer, want):
    assert rf.parse_spot_spacing({"lights": answer}) == want


def test_a_spot_grid_fills_the_ceiling_the_frame_did_not_show():
    area = rf.floor_area(DA["geometry"])
    lights = rf.merge_lights({"chandeliers": 0, "spots": 4}, [0, 0, 0, 0, 0], spacing=1.5, area=area)
    assert 9 <= lights["spots"] <= 13
    # the spacing is kept to what ceilings have: a 1.0 m guess does not give 24
    dense = rf.merge_lights({"chandeliers": 0, "spots": 4}, [], spacing=1.0, area=area)
    assert 9 <= dense["spots"] <= 15
    # no grid, too few seen or no area: the count seen
    assert rf.merge_lights({"chandeliers": 0, "spots": 4}, [], spacing=None, area=area)["spots"] == 4
    assert rf.merge_lights({"chandeliers": 0, "spots": 2}, [], spacing=1.5, area=area)["spots"] == 2
    assert rf.merge_lights({"chandeliers": 0, "spots": 4}, [], spacing=1.5, area=None)["spots"] == 4
    # never fewer than seen
    assert rf.merge_lights({"chandeliers": 0, "spots": 20}, [], spacing=2.5, area=area)["spots"] == 20


@pytest.fixture
def _env(tmp_path, monkeypatch):
    monkeypatch.setattr(rf, "FINISH_WORK_DIR", tmp_path)
    with patch("app.services.llm.get_redis", return_value=AsyncFakeRedis()):
        yield


async def test_the_rescan_as_prod_answered_it(_env):
    """The answers prod logged for daa356c3: walls saw no spots, the one ceiling frame 4 and «tiered»."""
    async def fake(**kw):
        if kw["tool_choice"] == "report_surfaces":
            return LLMMessage([ToolUseBlock(name="report_surfaces", input={
                "ceiling": {"kind": "plain", "color": "#E1E1E1", "tiered": True, "step_cm": 0,
                            "confidence": 0.8},
                "projectors": 0,
                "lights": {"chandeliers": 0, "spots": 4, "spot_grid": True, "spot_spacing_m": 1.5}})])
        return LLMMessage([ToolUseBlock(name="report_finish", input={
            "walls": [{"image_index": 0, "kind": "decor_plaster", "color": "#DCD4CB", "confidence": 0.9,
                       "wall_pattern": {"type": "none"}, "mural": {"present": False}}],
            "objects": [], "chairs": "dining", "ceiling_spots": 0, "radiator_under_window": False})])

    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=[(b"x", "image/jpeg")] * 2, wall_ids=["0", "4"],
                                      surface_images=[(b"c", "image/jpeg", "ceiling")],
                                      geometry=DA["geometry"], ceiling_h=DA["ceiling_h"])
    assert res["ceiling"]["tiered"] is False
    assert res["lights"]["spots"] >= 9


# ── 4. the computers on the conference table, no desk drawn along wall 0 ────────────────────
def _da_boxes(entries=None, objects=None):
    entries = DA["room_scan"]["finish_analysis"]["objects"] if entries is None else entries
    objs = merge_table_rows(DA["room_scan"]["objects"] if objects is None else objects)
    return equipment_boxes(entries, DA["geometry"], objs, DA["ceiling_h"])


def test_the_monitor_and_pc_stand_on_the_scanned_table():
    boxes = _da_boxes()
    assert not any(b["type"] == "desk" for b in boxes)
    table = next(o for o in DA["room_scan"]["objects"] if o["category"] == "table")
    on = [b for b in boxes if b["type"] in ("monitor", "pc")]
    assert sorted(b["type"] for b in on) == ["monitor", "pc"]
    for b in on:
        assert math.hypot(b["x"] - table["x"], b["y"] - table["y"]) <= table["width"] / 2 + 0.01
        assert b["elevation"] == pytest.approx(table["height"], abs=0.01)
    # the radiator stays where it was
    assert [b["wall_id"] for b in boxes if b["type"] == "radiator"] == ["1"]


def test_a_table_far_across_the_room_does_not_take_a_wall_desk():
    # the same answer with the table moved 4 m off: the old plain desk along the wall
    table = next(o for o in DA["room_scan"]["objects"] if o["category"] == "table")
    far = [o if o is not table else {**o, "x": o["x"] - 2.9, "y": o["y"] - 2.9}
           for o in DA["room_scan"]["objects"]]
    assert any(b["type"] == "desk" for b in _da_boxes(objects=far))
