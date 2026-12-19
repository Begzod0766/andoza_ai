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
