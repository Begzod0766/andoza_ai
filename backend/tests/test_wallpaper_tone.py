"""app.services.wallpaper_tone: the seller's brightness slider, applied to the picture on the server.

One 256-entry curve per 8-bit channel, the same on the site's live preview (frontend
src/lib/wallpaperTone.ts): linear gain, and above 0.8 the highlights are eased in so white is never
clipped flat and the pattern's light detail stays.
"""
from __future__ import annotations

import io

import numpy as np
import pytest
from PIL import Image

from app.services.wallpaper_tone import (
    BRIGHTNESS_MAX,
    BRIGHTNESS_MIN,
    apply_brightness,
    is_neutral,
    tone_lut,
)


def test_range():
    assert (BRIGHTNESS_MIN, BRIGHTNESS_MAX) == (0.6, 1.8)


def test_one_is_the_identity():
    assert tone_lut(1.0) == list(range(256))
    assert is_neutral(1.0) and is_neutral(None) and is_neutral(1.0004) and not is_neutral(1.05)


@pytest.mark.parametrize("b", [0.6, 0.85, 1.2, 1.6, 1.8])
def test_monotonic_and_in_range(b):
    lut = tone_lut(b)
    assert len(lut) == 256 and lut[0] == 0
    assert all(0 <= v <= 255 for v in lut)
    assert all(a <= c for a, c in zip(lut, lut[1:]))


def test_darkening_is_a_plain_gain():
    lut = tone_lut(0.6)
    assert lut[200] == 120 and lut[255] == 153


def test_brightening_keeps_highlight_detail():
    """The grey-photographed white «Almaty» (mean 147, p95 190) comes out near white, and the
    light end still has steps: no flat clipped plateau."""
    lut = tone_lut(1.6)
    assert 222 <= lut[147] <= 232
    assert 244 <= lut[190] <= 252
    assert lut[100] == 160  # below the knee: plain gain
    assert len(set(lut[190:256])) >= 6


def test_the_curve_is_smooth_at_the_knee():
    """No kink: the steps just under and over the knee are about the same size."""
    lut = tone_lut(1.6)
    knee = int(0.8 / 1.6 * 255)  # 127
    below = lut[knee] - lut[knee - 5]
    above = lut[knee + 5] - lut[knee]
    assert abs(below - above) <= 1


def _jpeg(value: int, size=(64, 48)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, (value, value, value)).save(buf, "JPEG", quality=95)
    return buf.getvalue()


def test_apply_brightness_brightens_a_jpeg():
    out = apply_brightness(_jpeg(147), 1.6)
    assert out.content_type == "image/jpeg"
    im = Image.open(io.BytesIO(out.data))
    assert im.size == (64, 48)
    assert 220 <= np.asarray(im.convert("RGB")).mean() <= 234


def test_apply_brightness_keeps_transparency():
    im = Image.new("RGBA", (16, 16), (100, 100, 100, 255))
    im.putpixel((0, 0), (100, 100, 100, 0))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    out = apply_brightness(buf.getvalue(), 1.2)
    assert out.content_type == "image/webp"
    back = Image.open(io.BytesIO(out.data)).convert("RGBA")
    assert back.getpixel((0, 0))[3] < 10 and back.getpixel((5, 5))[3] > 245


def test_unreadable_is_none():
    assert apply_brightness(b"not an image", 1.2) is None


# ── The automatic suggestion (spec 2026-12-20-wallpaper-auto-brightness) ─────────────────────────

from app.services.wallpaper_tone import AUTO_DARK_P95, AUTO_MAX, AUTO_TARGET, auto_brightness  # noqa: E402


def _grey(level: int, light: int | None = None, mode: str = "RGB") -> bytes:
    """A photo mostly at *level*, with 10 % of it at *light* (its bright spots, the p95)."""
    a = np.full((100, 100, 3), level, np.uint8)
    if light is not None:
        a[:10] = light
    buf = io.BytesIO()
    Image.fromarray(a).convert(mode).save(buf, "PNG")
    return buf.getvalue()


def _toned_p95(data: bytes, b: float) -> float:
    out = apply_brightness(data, b)
    a = np.asarray(Image.open(io.BytesIO(out.data)).convert("L"), dtype=np.float64)
    return float(np.percentile(a, 95))


def test_auto_target_is_near_white():
    assert 235 <= AUTO_TARGET <= 240


def test_a_grey_photographed_white_is_brightened_to_near_white():
    """«Almaty» (prod 2026-12-19, evened out): mean 147, p95 163 → about 1.55."""
    data = _grey(147, 163)
    b = auto_brightness(data)
    assert b == pytest.approx(1.55)
    assert 232 <= _toned_p95(data, b) <= 242


def test_a_white_photo_already_bright_stays_as_it_is():
    """«home» (prod, evened out): p95 247 → the raw value 0.955 is within 0.05 of 1."""
    assert auto_brightness(_grey(226, 247)) == 1.0


def test_a_very_white_photo_is_never_darkened():
    """Owner's decision 2026-12-20: the suggestion only brightens. A white paper (p95 255) would
    otherwise get ~0.93 and turn grey, the «home» problem again; darkening is the shop's own slider."""
    assert auto_brightness(_grey(250, 255)) == 1.0
    assert auto_brightness(_grey(255)) == 1.0
    assert auto_brightness(_grey(220, 240)) == 1.0  # p95 240


def test_within_the_dead_band_is_one():
    assert auto_brightness(_grey(243)) == 1.0  # 0.971
    assert auto_brightness(_grey(240)) == 1.0  # 0.983
    assert auto_brightness(_grey(230)) == 1.1  # 1.106: outside the band


@pytest.mark.parametrize("level,expected", [(0, 1.0), (20, 1.0), (151, 1.0), (152, 1.6), (255, 1.0)])
def test_clamped_to_the_range(level, expected):
    assert auto_brightness(_grey(level)) == expected


@pytest.mark.parametrize("level", [40, 100, 150, 152, 155, 160, 180, 200, 215, 240])
def test_on_the_grid(level):
    b = auto_brightness(_grey(level))
    assert 1.0 <= b <= AUTO_MAX
    assert round(b * 20) == pytest.approx(b * 20)


# ── Dark photos are left as they are (prod 2026-12-20: dark papers were brightened to 1.8) ───────


def test_the_dark_threshold_and_the_ceiling():
    """p95 under 152 is a dark (or wooden) paper, not a grey-photographed white; above it no photo
    needs more than 1.65 (prod measurement, 146 wallpapers), so the suggestion stops at 1.6."""
    assert (AUTO_DARK_P95, AUTO_MAX) == (152.0, 1.6)
    assert AUTO_MAX <= BRIGHTNESS_MAX


@pytest.mark.parametrize(
    "name,level,light,expected",
    [
        ("Ostima 98739 Male, a dark paper", 72, 82, 1.0),
        ("AS Creation Perfect 38752-1, a dark paper", 96, 127, 1.0),
        ("Pol 46, a floor", 104, 118, 1.0),
        ("Yog'och 09-1, wood", 140, 148, 1.0),
        ("Almaty, a grey-photographed white", 148, 164, 1.55),
        ("МОФ 4208-1, a grey-photographed light paper", 160, 165, 1.55),
        ("Jakon, a grey-photographed light paper, capped", 137, 155, 1.6),
        ("home, a white marble", 222, 247, 1.0),
    ],
)
def test_prod_wallpapers(name, level, light, expected):
    """Mean and p95 from the prod measurement (2026-12-20), as a synthetic photo."""
    assert auto_brightness(_grey(level, light)) == expected, name


def test_just_under_the_threshold_is_left_as_it_is():
    assert auto_brightness(_grey(140, 151)) == 1.0
    assert auto_brightness(_grey(140, 152)) == 1.6


@pytest.mark.parametrize("p95,expected", [(151, 1.0), (152, 1.6), (153, 1.6)])
def test_the_dark_threshold_edges(p95, expected):
    """Review 2026-12-21, 04: p95 151 is left as it is; 152 itself is NOT in the dark group (the
    rule is p95 < 152), and neither is 153."""
    assert auto_brightness(_grey(140, p95)) == expected
    assert auto_brightness(_grey(p95)) == expected


def test_never_above_the_ceiling():
    assert max(auto_brightness(_grey(v)) for v in range(0, 256, 3)) == AUTO_MAX


def test_transparent_pixels_do_not_count():
    a = np.zeros((100, 100, 4), np.uint8)
    a[..., :3] = 160
    a[:50, :, 3] = 255  # half the picture, the rest fully transparent white
    a[50:, :, :3] = 255
    buf = io.BytesIO()
    Image.fromarray(a, "RGBA").save(buf, "PNG")
    assert auto_brightness(buf.getvalue()) == auto_brightness(_grey(160))


def test_unreadable_raises():
    with pytest.raises(ValueError):
        auto_brightness(b"not an image")
