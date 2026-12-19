"""The computer classroom re-scan of 2026-12-12 (prod room ac3dbc02, after #544/#545): about 20
monitors on 3 desk rows came back as 2, the projector, AC and whiteboard and the portrait mural were
missed, and the blue wall with yellow and black stripes came back as yellow wallpaper.

The fixture is that scan's geometry, captured walls and objects, and the objects the model returned.
No real AI call: the vision model is always a mock (the frames are not stored, so the real answers
can't be replayed)."""
from __future__ import annotations

import io
import json
import os
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests-only-32chars!!")
os.environ.setdefault("AI_FEATURES_ENABLED", "true")
os.environ.setdefault("ANTHROPIC_API_KEY", "test-key")

from unittest.mock import AsyncMock, patch

import pytest
from fakeredis.aioredis import FakeRedis as AsyncFakeRedis
from PIL import Image

from app.services import room_finish as rf
from app.services.llm import LLMMessage, ToolUseBlock
from app.services.room_finish import (
    SURFACES_TOOL, captured_wall_ids, parse_finish_answer, parse_projectors, room_hint,
    wall_context,
)
from app.services.room_scan_extras import equipment_boxes, merge_table_rows

_ROOM = json.loads((Path(__file__).parent / "fixtures" / "room_scan_classroom_ac3dbc02.json").read_text())


def _boxes(entries, objects=None):
    return equipment_boxes(entries, _ROOM["geometry"],
                           merge_table_rows(_ROOM["objects"] if objects is None else objects),
                           _ROOM["ceiling_h"])


def _wall(**kw):
    base = {"image_index": 0, "kind": "paint", "color": "#2F9BD6", "confidence": 0.9}
    base.update(kw)
    return base


# ── gap 1: monitors ───────────────────────────────────────────────────────────
def test_the_recorded_answer_now_fills_every_desk_row():
    """What prod got (one entry: 2 desk monitors by the 1.2 m wall 1) gave 2 boxes; the scan's desk
    rows and their chairs (7 + 9 + 1) now give one monitor a seat, capped one per 0.5 m of row."""
    monitors = [b for b in _boxes(_ROOM["recorded_objects"]) if b["type"] == "monitor"]
    assert 15 <= len(monitors) <= 20
    assert all(b["elevation"] == pytest.approx(0.8, abs=0.05) for b in monitors)  # on the desks


def test_no_desk_monitor_seen_no_fill():
    out = _boxes([{"type": "whiteboard", "count": 1, "mount": "wall", "x": 0.5, "confidence": 0.9,
                   "wall_id": "4"}])
    assert [b["type"] for b in out] == ["whiteboard"]


def test_a_home_dining_table_is_not_filled():
    """One long table and 6 chairs (a dining room) and a monitor on a desk by another wall: only
    the model's monitor is drawn, the table stays bare."""
    table = {"category": "table", "x": 3.5, "y": 4.0, "width": 2.0, "depth": 0.9, "height": 0.76,
             "rotation": 0.0}
    chairs = [{"category": "chair", "x": 2.8 + 0.7 * i, "y": 3.3 + 1.4 * j, "width": 0.5,
               "depth": 0.5, "height": 0.9, "rotation": 0.0} for i in range(3) for j in range(2)]
    out = _boxes([{"type": "monitor", "count": 1, "mount": "desk", "x": 0.5, "off_wall_m": 0.3,
                   "confidence": 0.9, "wall_id": "0"}], objects=[table, *chairs])
    assert sum(1 for b in out if b["type"] == "monitor") == 1


def test_wall_calls_are_told_the_wall_and_the_rooms_desk_rows():
    hint = room_hint(_ROOM["objects"])
    assert "3 desk rows" in hint and "16 chairs" in hint
    text = wall_context("3", _ROOM["geometry"], _ROOM["ceiling_h"], hint)
    assert "wall 3" in text and "6.7 m long" in text and "3.2 m high" in text and "a door" in text
    assert "desk rows" in text
    assert "a window" in wall_context("2", _ROOM["geometry"], None)
    assert room_hint([]) == "" and room_hint(None) == ""


# ── gap 2: projector, AC, whiteboard ──────────────────────────────────────────
def test_surfaces_tool_counts_ceiling_projectors():
    assert "projectors" in SURFACES_TOOL["input_schema"]["required"]
    assert parse_projectors({"projectors": 1}) == 1
    assert parse_projectors({"projectors": 7}) == 2
    assert parse_projectors({"projectors": "one"}) == 0 and parse_projectors(None) == 0


def test_a_projector_on_no_wall_hangs_over_the_room_middle():
    [b] = _boxes([{"type": "projector", "count": 1, "mount": "ceiling", "x": 0.5,
                   "confidence": 0.6, "wall_id": ""}])
    xs = [v[0] for v in _ROOM["geometry"]["vertices"]]
    ys = [v[1] for v in _ROOM["geometry"]["vertices"]]
    assert b["x"] == pytest.approx(sum(xs) / len(xs), abs=0.01)
    assert b["y"] == pytest.approx(sum(ys) / len(ys), abs=0.01)
    assert b["elevation"] > 2.0 and b["elevation"] + b["height"] < _ROOM["ceiling_h"]


def test_wall_prompt_asks_for_every_object_and_not_to_ignore_them():
    prompt = rf._PROMPT.lower()
    for word in ("every monitor", "air conditioner", "near the ceiling", "hanging from the ceiling",
                 "whiteboard", "still go into objects"):
        assert word in prompt, word


# ── gap 3: mural ──────────────────────────────────────────────────────────────
def test_a_mural_with_present_only_is_kept_at_a_default_size():
    walls, _ = parse_finish_answer({"walls": [_wall(mural={"present": True})]}, 1)
    m = walls[0]["mural"]
    assert (m["width"], m["height"]) == (0.3, 0.5) and m["x"] == 0.35 and m["y"] == 0.25
    assert "_box" not in m


def test_a_mural_with_only_its_image_box_takes_its_size_from_the_box():
    box = {"left": 0.55, "top": 0.1, "right": 0.95, "bottom": 0.7}
    walls, _ = parse_finish_answer(
        {"walls": [_wall(mural={"present": True, "image_box": box, "colors": ["#E63946"]})]}, 1)
    m = walls[0]["mural"]
    assert m["width"] == pytest.approx(0.4) and m["height"] == pytest.approx(0.6)
    assert m["x"] == pytest.approx(0.55) and m["y"] == pytest.approx(0.1)
    assert m["_box"] == [0.55, 0.1, 0.95, 0.7] and m["colors"] == ["#E63946"]


def test_mural_absent_or_too_small_still_dropped():
    for mural in ({"present": False}, {"present": True, "width": 0.01, "height": 0.5}):
        walls, _ = parse_finish_answer({"walls": [_wall(mural=mural)]}, 1)
        assert "mural" not in walls[0]


# ── gap 4: painted stripes read as wallpaper ──────────────────────────────────
def test_broad_stripes_on_wallpaper_are_paint():
    """Wall 4's answer as stored on prod: oboy #FFD700, blue stripes 0.5 m apart."""
    stripes = {"type": "stripes", "spacing_m": 0.5, "accent_kind": "paint", "orientation": "vertical",
               "accent_color": "#0000FF", "accent_width_m": 0.1}
    walls, _ = parse_finish_answer({"walls": [_wall(kind="oboy", color="#FFD700",
                                                    accent_color="#0000FF", wall_pattern=stripes)]}, 1)
    assert walls[0]["kind"] == "paint" and "accent_color" not in walls[0]
    assert walls[0]["pattern"]["type"] == "stripes"


@pytest.mark.parametrize("pattern", [
    {"type": "diagonal", "accent_color": "#1A1A1A", "angle_deg": 40},
    {"type": "chevron", "accent_color": "#1A1A1A"},
])
def test_slants_and_arrows_on_wallpaper_are_paint(pattern):
    walls, _ = parse_finish_answer({"walls": [_wall(kind="oboy", wall_pattern=pattern)]}, 1)
    assert walls[0]["kind"] == "paint"


def test_thin_printed_stripes_stay_wallpaper():
    stripes = {"type": "stripes", "spacing_m": 0.12, "accent_width_m": 0.03, "accent_color": "#C0A060"}
    walls, _ = parse_finish_answer({"walls": [_wall(kind="oboy", color="#F5EBD0", accent_color="#C0A060",
                                                    wall_pattern=stripes)]}, 1)
    assert walls[0]["kind"] == "oboy" and walls[0]["accent_color"] == "#C0A060"


def test_wall_prompt_says_the_base_is_the_background_and_stripes_are_paint():
    prompt = rf._PROMPT.lower()
    assert "background the stripes run over" in prompt
    assert "broad painted stripes" in prompt and "even over only part of the wall" in prompt


# ── frame mapping ─────────────────────────────────────────────────────────────
def test_captured_walls_map_and_the_corner_sliver_is_dropped():
    """6 captured walls, 5 Studio walls: the 13 cm piece at the window corner no longer joins the
    6.7 m wall 3's call."""
    assert captured_wall_ids(_ROOM["raw"], _ROOM["geometry"]) == ["0", "4", "2", "1", None, "3"]


# ── the whole flow, mocked ────────────────────────────────────────────────────
def _jpeg() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (64, 48), "#2F9BD6").save(out, "JPEG")
    return out.getvalue()


@pytest.fixture(autouse=True)
def _env(tmp_path, monkeypatch):
    monkeypatch.setattr(rf, "FINISH_WORK_DIR", tmp_path)
    with patch("app.services.llm.get_redis", return_value=AsyncFakeRedis()):
        yield


async def test_analysis_adds_the_ceiling_projector_and_tells_each_wall_its_context():
    seen: list[str] = []

    async def fake(**kw):
        texts = [b["text"] for b in kw["messages"][0]["content"] if b["type"] == "text"]
        if kw["tool_choice"] == "report_surfaces":
            return LLMMessage([ToolUseBlock(name="report_surfaces", input={
                "ceiling": {"kind": "panels", "color": "#1C1C1C", "confidence": 0.8},
                "projectors": 1})])
        seen.append(texts[0])
        return LLMMessage([ToolUseBlock(name="report_finish", input={
            "walls": [_wall()], "objects": [], "chairs": "office"})])

    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(
            user_id="u", room_id="r", source="scan_frames", images=[(_jpeg(), "image/jpeg")] * 2,
            wall_ids=["3", "4"], surface_images=[(_jpeg(), "image/jpeg", "ceiling")],
            geometry=_ROOM["geometry"], scan_objects=_ROOM["objects"], ceiling_h=_ROOM["ceiling_h"])
    [proj] = res["objects"]
    assert proj["type"] == "projector" and proj["wall_id"] == "" and proj["mount"] == "ceiling"
    assert any("wall 3: about 6.7 m long" in t and "3 desk rows" in t for t in seen)
    assert any("wall 4: about 5.7 m long" in t for t in seen)
    [b] = _boxes(res["objects"])
    assert b["type"] == "projector"


async def test_a_walls_own_projector_wins_over_the_ceiling_count():
    async def fake(**kw):
        if kw["tool_choice"] == "report_surfaces":
            return LLMMessage([ToolUseBlock(name="report_surfaces", input={"projectors": 1})])
        return LLMMessage([ToolUseBlock(name="report_finish", input={
            "walls": [_wall()], "chairs": "office",
            "objects": [{"type": "projector", "count": 1, "mount": "ceiling", "x": 0.4,
                         "confidence": 0.85}]})])

    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(
            user_id="u", room_id="r", source="scan_frames", images=[(_jpeg(), "image/jpeg")],
            wall_ids=["4"], surface_images=[(_jpeg(), "image/jpeg", "ceiling")],
            geometry=_ROOM["geometry"])
    [proj] = res["objects"]
    assert proj["wall_id"] == "4" and proj["count"] == 1
