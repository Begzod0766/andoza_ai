"""The classroom re-scan of 2026-12-12 (prod room 28b77c10, after #546): the yellow window wall
(4.9 m, a 3.94 × 1.81 m window over 46 % of it) came back paint #000000 with a #000000 chevron band,
so the band vanished; the scan before (ac3dbc02) had it yellow #E2E000 with a black band.

Facing the window the phone exposes for the daylight and the wall comes out far darker than it is.
No real AI call: the vision model is always a mock (the frames are not stored)."""
from __future__ import annotations

import io
import os

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests-only-32chars!!")
os.environ.setdefault("AI_FEATURES_ENABLED", "true")
os.environ.setdefault("ANTHROPIC_API_KEY", "test-key")

import base64
from unittest.mock import AsyncMock, patch

import pytest
from fakeredis.aioredis import FakeRedis as AsyncFakeRedis
from PIL import Image, ImageStat

from app.services import room_finish as rf
from app.services.llm import LLMMessage, ToolUseBlock
from app.services.room_finish import (
    EXTREME_CONFIDENCE, FINISH_CONFIDENCE_MIN, frame_light, guard_extreme, parse_finish_answer,
    relight, wall_context, window_share,
)

#: Room 28b77c10's walls (prod, SELECT only): wall 4 is the window wall, wall 3 the 1.25 m pier.
_GEOMETRY = {"walls": [
    {"id": "0", "length": 6.699, "elements": [
        {"type": "eshik", "width": 1.183, "height": 2.154, "sill_height": 0.0}]},
    {"id": "1", "length": 5.652, "elements": []},
    {"id": "2", "length": 5.701, "elements": []},
    {"id": "3", "length": 1.25, "elements": []},
    {"id": "4", "length": 4.898, "elements": [
        {"type": "deraza", "width": 3.943, "height": 1.81, "sill_height": 0.928}]},
]}
_CEILING_H = 3.15


def _jpeg(wall: str, window_share: float = 0.0, size=(120, 160)) -> bytes:
    """A frame: the top *window_share* blown-out white (the window), the rest *wall*."""
    im = Image.new("RGB", size, wall)
    if window_share:
        im.paste((255, 255, 255), (0, 0, size[0], round(size[1] * window_share)))
    out = io.BytesIO()
    im.save(out, "JPEG", quality=95)
    return out.getvalue()


#: The yellow wall as an underexposed frame shows it beside a bright window.
_DIM_YELLOW = "#4A4410"


# ── measuring the light ──────────────────────────────────────────────────────
def test_a_dim_wall_under_a_bright_window_is_backlit():
    backlit, gain = frame_light(_jpeg(_DIM_YELLOW, 0.4))
    assert backlit and gain == pytest.approx(1.8)


@pytest.mark.parametrize("frame", [
    _jpeg("#E2E000"),             # a lit yellow wall
    _jpeg("#E2E000", 0.4),        # a window, the wall still well exposed
    _jpeg("#F6F6F6"),             # a white wall, all of it near white
    _jpeg("#202020"),             # a genuinely dark wall, no window
])
def test_ordinary_frames_are_not_backlit(frame):
    assert frame_light(frame) == (False, 1.0)


def test_junk_is_not_backlit():
    assert frame_light(b"not an image") == (False, 1.0)
    assert relight(b"not an image", "image/jpeg") == (b"not an image", "image/jpeg", False)


def test_relight_brightens_the_wall_and_keeps_the_window_white():
    data, media_type, backlit = relight(_jpeg(_DIM_YELLOW, 0.4), "image/png")
    assert backlit and media_type == "image/jpeg"
    with Image.open(io.BytesIO(data)) as im:
        wall = ImageStat.Stat(im.crop((0, 120, 120, 160))).mean
        window = ImageStat.Stat(im.crop((0, 0, 120, 40))).mean
    assert wall[0] > 0x4A * 1.6 and wall[1] > 0x44 * 1.6  # yellow again, not near black
    assert min(window) > 245


def test_an_ordinary_frame_goes_as_it_came():
    frame = _jpeg("#E2E000")
    assert relight(frame, "image/jpeg") == (frame, "image/jpeg", False)


# ── the window wall's answer ─────────────────────────────────────────────────
def test_window_share_of_the_classroom_walls():
    assert window_share("4", _GEOMETRY, _CEILING_H) == pytest.approx(0.462, abs=0.005)
    assert window_share("0", _GEOMETRY, _CEILING_H) == 0.0  # a door is not a window
    assert window_share("9", _GEOMETRY, _CEILING_H) == 0.0
    assert window_share("4", None, None) == 0.0


def _prod_answer() -> dict:
    """What the model gave for wall 4 (as stored): black paint, a black chevron band."""
    return {"walls": [{"image_index": 0, "kind": "paint", "color": "#000000", "confidence": 0.9,
                       "wall_pattern": {"type": "chevron", "accent_color": "#000000",
                                        "accent_kind": "other", "band_top_m": 2.7,
                                        "band_height_m": 0.3, "points": "right"}}]}


def test_the_recorded_answer_no_longer_paints_the_window_wall_black():
    [w], _ = parse_finish_answer(_prod_answer(), 1)
    assert "pattern" not in w  # a black band on black is not a pattern
    assert guard_extreme(w, backlit=False, share=window_share("4", _GEOMETRY, _CEILING_H))
    assert w["confidence"] == EXTREME_CONFIDENCE < FINISH_CONFIDENCE_MIN  # Studio: unticked


@pytest.mark.parametrize("color,backlit,share,guarded", [
    ("#101010", True, 0.0, True),    # wall 3: the pier beside the window, a backlit frame
    ("#101010", False, 0.0, False),  # a dark wall in an ordinary frame stays as it is
    ("#000000", False, 0.46, True),  # mostly window: too dark to trust
    ("#E2E000", True, 0.46, False),  # a believable colour is kept
    ("#FFFFFF", True, 0.0, True),    # washed out by the window
    ("#FFFFFF", False, 0.46, False),  # a white wall with a big window is common
])
def test_guard_extreme(color, backlit, share, guarded):
    w = {"color": color, "confidence": 0.9}
    assert guard_extreme(w, backlit, share) is guarded
    assert w["confidence"] == (EXTREME_CONFIDENCE if guarded else 0.9)


# ── accent vs base ───────────────────────────────────────────────────────────
def test_an_accent_the_same_as_the_base_is_rejected():
    def parse(base, accent, kind="other"):
        [w], _ = parse_finish_answer({"walls": [{
            "image_index": 0, "kind": "paint", "color": base, "confidence": 0.9,
            "wall_pattern": {"type": "stripes", "accent_color": accent, "accent_kind": kind,
                             "spacing_m": 0.6, "accent_width_m": 0.1}}]}, 1)
        return w.get("pattern")

    assert parse("#E2E000", "#000000")["accent_color"] == "#000000"  # the old scan: kept
    assert parse("#000000", "#000000") is None
    assert parse("#101010", "#202020") is None  # too close to see
    assert parse("#EFE7DA", "#E8E0D0", "wood")["accent_color"] == "#7A5230"  # the kind's colour
    assert parse("#E2E000", "#E0DE05")["accent_color"] == "#939200"  # a darker base


# ── what the model is told ───────────────────────────────────────────────────
def test_only_a_window_wall_is_told_about_the_bright_window():
    assert "far brighter than the wall" in wall_context("4", _GEOMETRY, _CEILING_H)
    assert "far brighter" not in wall_context("0", _GEOMETRY, _CEILING_H)
    assert wall_context("4", _GEOMETRY, _CEILING_H, " Hint.").endswith(" Hint.")


def test_prompt_keeps_the_base_colour_around_a_chevron_band():
    assert "the plain wall around them" in rf._PROMPT


# ── the whole flow, mocked ───────────────────────────────────────────────────
@pytest.fixture(autouse=True)
def _env(tmp_path, monkeypatch):
    monkeypatch.setattr(rf, "FINISH_WORK_DIR", tmp_path)
    with patch("app.services.llm.get_redis", return_value=AsyncFakeRedis()):
        yield


def _sent_images(kw) -> list[bytes]:
    return [base64.b64decode(b["source"]["data"]) for b in kw["messages"][0]["content"]
            if b["type"] == "image"]


async def test_backlit_frames_go_brightened_and_a_black_answer_is_not_applied():
    sent: list[bytes] = []
    texts: list[str] = []

    async def fake(**kw):
        sent.extend(_sent_images(kw))
        texts.append(kw["messages"][0]["content"][0]["text"])
        ans = _prod_answer()
        ans["walls"].append({**ans["walls"][0], "image_index": 1})
        return LLMMessage([ToolUseBlock(name="report_finish", input=ans)])

    frames = [(_jpeg(_DIM_YELLOW, 0.4), "image/jpeg")] * 2
    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(
            user_id="u", room_id="r", source="scan_frames", images=frames, wall_ids=["4", "4"],
            geometry=_GEOMETRY, ceiling_h=_CEILING_H)
    assert all(s != frames[0][0] for s in sent)  # brightened before the model saw them
    assert "far brighter than the wall" in texts[0]
    w = res["walls"]["4"]
    assert w["confidence"] < FINISH_CONFIDENCE_MIN and "pattern" not in w


async def test_the_well_exposed_frame_of_the_wall_wins():
    """One frame aimed into the window (black, 0.9), one at the wall beside it (yellow, 0.7)."""
    async def fake(**kw):
        return LLMMessage([ToolUseBlock(name="report_finish", input={"walls": [
            {"image_index": 0, "kind": "paint", "color": "#000000", "confidence": 0.9},
            {"image_index": 1, "kind": "paint", "color": "#E2E000", "confidence": 0.7,
             "wall_pattern": {"type": "chevron", "accent_color": "#000000",
                              "accent_kind": "other", "points": "right"}},
        ]})])

    frames = [(_jpeg(_DIM_YELLOW, 0.4), "image/jpeg"), (_jpeg("#E2E000"), "image/jpeg")]
    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(
            user_id="u", room_id="r", source="scan_frames", images=frames, wall_ids=["4", "4"],
            geometry=_GEOMETRY, ceiling_h=_CEILING_H)
    w = res["walls"]["4"]
    assert w["color"] == "#E2E000" and w["confidence"] == 0.7
    assert w["pattern"]["accent_color"] == "#000000"
