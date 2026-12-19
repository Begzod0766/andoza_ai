"""Office 24fffda9 (2026-12-19): wall panels, decorative plaster, ceiling spots counted on the wall
frames, no pattern inferred onto a window wall. No real AI call: the vision model is a mock."""
from __future__ import annotations

import json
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

OF = json.loads((Path(__file__).parent / "fixtures" / "room_scan_24fffda9.json").read_text())
STRIPES = {"type": "stripes", "accent_color": "#3B2A20", "accent_kind": "wood",
           "accent_width_m": 0.1, "spacing_m": 0.2, "orientation": "vertical"}


def _wall(**kw):
    return {"image_index": 0, "color": "#C8C8C4", "confidence": 0.9,
            "wall_pattern": {"type": "none"}, "mural": {"present": False}, **kw}


def test_the_tool_offers_panel_and_decorative_plaster():
    kinds = rf.FINISH_TOOL["input_schema"]["properties"]["walls"]["items"]["properties"]["kind"]["enum"]
    assert "panel" in kinds and "decor_plaster" in kinds
    assert "panel" in rf._PROMPT and "decor_plaster" in rf._PROMPT


def test_decorative_plaster_keeps_its_pattern_colour():
    [w], _ = rf.parse_finish_answer({"walls": [_wall(kind="decor_plaster", accent_color="#E9E9E6")]}, 1)
    assert w["kind"] == "decor_plaster" and w["accent_color"] == "#E9E9E6"


def test_a_panel_wall_keeps_its_slats():
    [w], _ = rf.parse_finish_answer({"walls": [_wall(kind="panel", wall_pattern=STRIPES)]}, 1)
    assert w["kind"] == "panel" and w["pattern"]["type"] == "stripes"
    # a slat seen on another frame goes onto a panel winner too
    merged = rf.merge_walls([("5", {"kind": "panel", "color": "#C8C8C4", "confidence": 0.9}),
                             ("5", {"kind": "panel", "color": "#C8C8C4", "confidence": 0.6,
                                    "pattern": w["pattern"]})])
    assert merged["5"]["pattern"]["type"] == "stripes"


def test_no_pattern_is_inferred_onto_a_wall_with_a_window():
    walls = json.loads(json.dumps(OF["room_scan"]["finish_analysis"]["walls"]))
    walls["1"].pop("pattern")       # what the model gave for the window wall: plain
    out = rf.infer_opposite_patterns(walls, OF["geometry"])
    assert "pattern" not in out["1"]


def test_the_tool_asks_each_wall_for_the_ceiling_spots():
    props = rf.FINISH_TOOL["input_schema"]
    assert "ceiling_spots" in props["properties"] and "ceiling_spots" in props["required"]
    assert rf.parse_ceiling_spots({"ceiling_spots": 9}) == 9
    assert rf.parse_ceiling_spots({"ceiling_spots": 999}) == rf.MAX_SPOTS
    assert rf.parse_ceiling_spots({"ceiling_spots": "x"}) == 0
    assert rf.parse_ceiling_spots(None) == 0


@pytest.fixture
def _env(tmp_path, monkeypatch):
    monkeypatch.setattr(rf, "FINISH_WORK_DIR", tmp_path)
    with patch("app.services.llm.get_redis", return_value=AsyncFakeRedis()):
        yield


async def test_the_room_has_as_many_spots_as_the_best_view_saw(_env):
    """The ceiling frame looks straight up and sees one spot; a wall frame sees the ceiling strip."""
    async def fake(**kw):
        if kw["tool_choice"] == "report_surfaces":
            return LLMMessage([ToolUseBlock(name="report_surfaces", input={
                "ceiling": {"kind": "plain", "color": "#D9D9D9", "tiered": False, "confidence": 0.8},
                "projectors": 0, "lights": {"chandeliers": 0, "spots": 1}})])
        label = [b["text"] for b in kw["messages"][0]["content"] if b["type"] == "text"][1]
        return LLMMessage([ToolUseBlock(name="report_finish", input={
            "walls": [_wall(kind="decor_plaster")], "objects": [], "chairs": "none",
            "ceiling_spots": 8 if "wall 5" in label else 3})])

    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=[(b"x", "image/jpeg")] * 2, wall_ids=["4", "5"],
                                      surface_images=[(b"c", "image/jpeg", "ceiling")])
    assert res["lights"] == {"chandeliers": 0, "spots": 8}


async def test_wall_spots_alone_still_give_lights(_env):
    async def fake(**kw):
        return LLMMessage([ToolUseBlock(name="report_finish", input={
            "walls": [_wall(kind="paint")], "objects": [], "chairs": "none", "ceiling_spots": 6})])

    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=[(b"x", "image/jpeg")], wall_ids=["4"])
    assert res["lights"] == {"chandeliers": 0, "spots": 6}


def test_the_prompt_asks_for_a_radiator_half_hidden_under_a_window():
    p = rf._PROMPT.lower()
    assert "radiator" in p and "curtain" in p and "below the window" in p


def test_the_tool_asks_yes_or_no_for_a_radiator_under_the_window():
    s = rf.FINISH_TOOL["input_schema"]
    assert s["properties"]["radiator_under_window"]["type"] == "boolean"
    assert "radiator_under_window" in s["required"]


def test_a_yes_adds_a_radiator_on_a_window_wall_only():
    geom = OF["geometry"]
    add = {"walls": [], "objects": [], "radiator_under_window": True}
    objs = rf.radiator_from_answer(add, [], "1", geom)
    assert objs == [{"type": "radiator", "count": 1, "mount": "wall", "x": 0.5,
                     "confidence": rf.RADIATOR_ANSWER_CONFIDENCE}]
    assert rf.radiator_from_answer(add, [], "4", geom) == []          # no window on wall 4
    listed = [{"type": "radiator", "count": 1, "mount": "wall", "x": 0.3, "confidence": 0.9}]
    assert rf.radiator_from_answer(add, listed, "1", geom) == listed  # already listed: kept as is
    assert rf.radiator_from_answer({"radiator_under_window": False}, [], "1", geom) == []


async def test_the_wall_calls_yes_becomes_a_radiator_object(_env):
    async def fake(**kw):
        return LLMMessage([ToolUseBlock(name="report_finish", input={
            "walls": [_wall(kind="decor_plaster")], "objects": [], "chairs": "none",
            "ceiling_spots": 0, "radiator_under_window": True})])

    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=[(b"x", "image/jpeg")], wall_ids=["1"],
                                      geometry=OF["geometry"])
    assert [(o["type"], o["wall_id"]) for o in res["objects"]] == [("radiator", "1")]
