"""Wall decor in the finish analysis (2026-12-12, computer classroom 44ef415a): diagonal
stripes, a chevron band and a mural, parsed, merged, cropped and stored. No real AI call:
the vision model is always a mock."""
from __future__ import annotations

import io
import os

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
    FINISH_TOOL, PATTERN_TYPES, crop_mural, infer_opposite_patterns, merge_walls,
    parse_finish_answer,
)


def _wall(**kw):
    base = {"image_index": 0, "kind": "paint", "color": "#F2C94C", "confidence": 0.9}
    base.update(kw)
    return base


_DIAG = {"type": "diagonal", "accent_color": "#1A1A1A", "accent_kind": "paint",
         "accent_width_m": 0.35, "spacing_m": 1.2, "angle_deg": 40, "second_color": "#F2C94C"}
_CHEVRON = {"type": "chevron", "accent_color": "#1A1A1A", "accent_kind": "paint",
            "band_top_m": 0.05, "band_height_m": 0.45, "points": "right"}
_MURAL = {"present": True, "x": 0.55, "y": 0.15, "width": 0.3, "height": 0.5,
          "colors": ["#E63946", "#2A9D8F", "#F4A261", "#264653", "#000000"],
          "image_box": {"left": 0.6, "top": 0.2, "right": 0.95, "bottom": 0.7}}


# ── schema ────────────────────────────────────────────────────────────────
def test_tool_offers_the_new_types_and_a_required_mural():
    item = FINISH_TOOL["input_schema"]["properties"]["walls"]["items"]
    assert {"diagonal", "chevron"} <= set(item["properties"]["wall_pattern"]["properties"]["type"]["enum"])
    assert PATTERN_TYPES[:3] == ("none", "stripes", "panels")  # old answers keep their meaning
    assert "mural" in item["required"]
    mural = item["properties"]["mural"]
    assert mural["type"] == "object" and mural["required"] == ["present"]


# ── old payloads ──────────────────────────────────────────────────────────
def test_an_old_answer_parses_exactly_as_before():
    """An answer with no mural and the 2026-12-11 pattern fields only."""
    stripes = {"type": "stripes", "accent_color": "#F2C94C", "accent_kind": "paint",
               "accent_width_m": 0.1, "spacing_m": 0.9, "orientation": "vertical"}
    walls, _ = parse_finish_answer({"walls": [_wall(color="#00BFFF", wall_pattern=stripes)]}, 1)
    assert walls == [{"image_index": 0, "kind": "paint", "color": "#00BFFF",
                      "pattern": stripes, "confidence": 0.9}]


def test_mural_absent_or_false_adds_nothing():
    for m in (None, {"present": False}, {"present": False, "x": 0.1, "width": 0.5, "height": 0.5},
              "yes", {"present": "true", "width": 0.5, "height": 0.5}):
        walls, _ = parse_finish_answer({"walls": [_wall(mural=m)]}, 1)
        assert "mural" not in walls[0], m


# ── diagonal ──────────────────────────────────────────────────────────────
def test_parse_keeps_a_diagonal_with_two_colours():
    walls, _ = parse_finish_answer({"walls": [_wall(color="#1E9BD7", wall_pattern=dict(_DIAG))]}, 1)
    assert walls[0]["pattern"] == {**_DIAG, "angle_deg": 40.0}
    assert "orientation" not in walls[0]["pattern"]


@pytest.mark.parametrize("given,want", [
    (None, 45.0), ("abc", 45.0), (0, 45.0), (5, 15.0), (88, 75.0), (-30, -30.0), (-80, -75.0),
    ("60 deg", 60.0),
])
def test_diagonal_angle_is_clamped_keeping_its_sign(given, want):
    p = {**_DIAG, "angle_deg": given}
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern=p)]}, 1)
    assert walls[0]["pattern"]["angle_deg"] == want


def test_diagonal_second_colour_dropped_when_it_does_not_fit_or_repeats():
    wide = {**_DIAG, "accent_width_m": 0.7, "spacing_m": 1.2}
    same = {**_DIAG, "second_color": "#1a1a1a"}
    for p in (wide, same, {**_DIAG, "second_color": "yellow"}):
        walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern=p)]}, 1)
        assert "second_color" not in walls[0]["pattern"]


def test_diagonal_aliases():
    for t in ("Diagonal", "slanted", "diagonal_stripes"):
        walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern={**_DIAG, "type": t})]}, 1)
        assert walls[0]["pattern"]["type"] == "diagonal"


# ── chevron ───────────────────────────────────────────────────────────────
def test_parse_keeps_a_chevron_band():
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern=dict(_CHEVRON))]}, 1)
    assert walls[0]["pattern"] == {**_CHEVRON, "spacing_m": 0.45}


def test_chevron_defaults_and_clamps():
    p = {"type": "zigzag", "band_height_m": 9, "band_top_m": -1, "points": "up"}
    walls, _ = parse_finish_answer({"walls": [_wall(color="#F2C94C", wall_pattern=p)]}, 1)
    got = walls[0]["pattern"]
    assert got["type"] == "chevron"
    assert got["band_height_m"] == 1.5 and got["band_top_m"] == 0.0 and got["points"] == "right"
    assert got["accent_color"] == "#9D8331"  # no colour given: a darker base
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern={"type": "chevron"})]}, 1)
    assert walls[0]["pattern"]["band_height_m"] == 0.4 and walls[0]["pattern"]["spacing_m"] == 0.4


# ── mural ─────────────────────────────────────────────────────────────────
def test_parse_keeps_a_mural_with_its_box_for_the_crop():
    walls, _ = parse_finish_answer({"walls": [_wall(image_index=1, mural=dict(_MURAL))]}, 2)
    m = walls[0]["mural"]
    assert (m["x"], m["y"], m["width"], m["height"]) == (0.55, 0.15, 0.3, 0.5)
    assert m["colors"] == ["#E63946", "#2A9D8F", "#F4A261", "#264653"]  # at most 4
    assert m["_box"] == [0.6, 0.2, 0.95, 0.7] and m["_image_index"] == 1


def test_mural_is_clipped_to_the_wall_and_needs_a_size():
    walls, _ = parse_finish_answer({"walls": [_wall(mural={**_MURAL, "x": 0.9, "y": None})]}, 1)
    m = walls[0]["mural"]
    assert m["x"] == 0.7 and m["y"] == 0.25  # x + width <= 1; a missing y centres it
    for bad in ({**_MURAL, "width": 0.01}, {**_MURAL, "height": 2}, {**_MURAL, "width": None}):
        walls, _ = parse_finish_answer({"walls": [_wall(mural=bad)]}, 1)
        assert "mural" not in walls[0]


def test_mural_without_a_sane_box_is_kept_without_a_crop():
    for box in (None, {"left": 0.5, "top": 0.2, "right": 0.52, "bottom": 0.7},
                {"left": 0.5, "top": 0.2, "right": 1.4, "bottom": 0.7}):
        walls, _ = parse_finish_answer({"walls": [_wall(mural={**_MURAL, "image_box": box})]}, 1)
        assert "_box" not in walls[0]["mural"] and "x" in walls[0]["mural"]


def test_merge_keeps_a_mural_seen_on_the_less_confident_frame():
    plain = {"kind": "paint", "color": "#F2C94C", "confidence": 0.9}
    with_mural = {"kind": "paint", "color": "#F0C850", "confidence": 0.6,
                  "mural": {"x": 0.5, "y": 0.1, "width": 0.3, "height": 0.5, "colors": []}}
    out = merge_walls([("3", plain), ("3", with_mural)])
    assert out["3"]["confidence"] == 0.9 and out["3"]["mural"]["x"] == 0.5


def test_decor_is_never_copied_to_the_opposite_wall():
    geometry = {"vertices": [[0, 0], [6, 0], [6, 4], [0, 4]],
                "walls": [{"id": str(i)} for i in range(4)]}
    for p in (_CHEVRON, {**_DIAG, "angle_deg": 40.0}):
        walls = {"0": {"kind": "paint", "color": "#F2C94C", "confidence": 0.9, "pattern": dict(p)},
                 "2": {"kind": "paint", "color": "#F2C94C", "confidence": 0.9}}
        assert "pattern" not in infer_opposite_patterns(walls, geometry)["2"]


# ── crop ──────────────────────────────────────────────────────────────────
def _jpeg(w=400, h=300) -> bytes:
    im = Image.new("RGB", (w, h), "#F2C94C")
    im.paste(Image.new("RGB", (100, 100), "#E63946"), (250, 50))
    out = io.BytesIO()
    im.save(out, "JPEG")
    return out.getvalue()


def test_crop_mural_cuts_the_box_with_a_margin():
    data = crop_mural(_jpeg(), [0.625, 1 / 6, 0.875, 0.5])
    im = Image.open(io.BytesIO(data))
    assert im.format == "JPEG"
    assert im.size == (116, 112)  # 100 x 100 plus 2 % of the frame each side
    r, g, b = im.getpixel((58, 56))
    assert r > 200 and g < 90


def test_crop_mural_shrinks_big_frames_and_rejects_junk():
    data = crop_mural(_jpeg(3000, 2000), [0.0, 0.0, 1.0, 1.0])
    assert max(Image.open(io.BytesIO(data)).size) == rf.MURAL_CROP_MAX_PX
    assert crop_mural(b"not an image", [0, 0, 1, 1]) is None
    assert crop_mural(_jpeg(), [0.5, 0.5, 0.5, 0.5]) is None


# ── end to end, mocked model ──────────────────────────────────────────────
@pytest.fixture(autouse=True)
def _env(tmp_path, monkeypatch):
    monkeypatch.setattr(rf, "FINISH_WORK_DIR", tmp_path)
    with patch("app.services.llm.get_redis", return_value=AsyncFakeRedis()):
        yield


def _answer(walls):
    return LLMMessage([ToolUseBlock(name="report_finish", input={"walls": walls})])


async def test_analysis_stores_the_crop_and_drops_the_private_keys():
    frames = [(_jpeg(), "image/jpeg"), (_jpeg(), "image/jpeg")]

    async def fake(**kw):
        n_imgs = sum(1 for b in kw["messages"][0]["content"] if b["type"] == "image")
        label = [b["text"] for b in kw["messages"][0]["content"] if b["type"] == "text"][1]
        if "wall 3" in label:  # one frame: the mural wall
            return _answer([_wall(mural=dict(_MURAL))])
        assert n_imgs == 1
        return _answer([_wall(color="#F2C94C", wall_pattern=dict(_CHEVRON))])

    stored: list[bytes] = []

    async def store(data: bytes) -> dict:
        stored.append(data)
        return {"image_key": "room-scan-murals/r/x.jpg", "image_url": "https://cdn.test/x.jpg"}

    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=frames, wall_ids=["2", "3"], store_image=store)
    m = res["walls"]["3"]["mural"]
    assert m["image_key"] == "room-scan-murals/r/x.jpg" and m["image_url"] == "https://cdn.test/x.jpg"
    assert "_box" not in m and "_image_index" not in m
    assert len(stored) == 1 and stored[0][:2] == b"\xff\xd8"
    assert res["walls"]["2"]["pattern"]["type"] == "chevron"


async def test_a_failing_store_keeps_the_mural_without_a_picture():
    async def store(data: bytes) -> dict:
        raise RuntimeError("s3 down")

    m = AsyncMock(return_value=_answer([_wall(mural=dict(_MURAL))]))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=[(_jpeg(), "image/jpeg")], wall_ids=["3"],
                                      store_image=store)
    mural = res["walls"]["3"]["mural"]
    assert "image_url" not in mural and "_box" not in mural and mural["width"] == 0.3


async def test_without_a_store_no_crop_is_made():
    m = AsyncMock(return_value=_answer([_wall(mural=dict(_MURAL))]))
    with patch("app.services.room_finish.call_llm", m), \
            patch("app.services.room_finish.crop_mural") as crop:
        res = await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                      images=[(_jpeg(), "image/jpeg")], wall_ids=None)
    crop.assert_not_called()
    assert set(res["walls"]["ALL"]["mural"]) == {"x", "y", "width", "height", "colors"}
