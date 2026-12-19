"""The seller's brightness slider for one wallpaper picture (spec 2026-12-19-wallpaper-brightness).

A phone often photographs a white paper grey («Almaty», prod 2026-12-19: mean RGB 147, p95 190), and
evening the light out keeps the overall brightness, so the Studio draws it grey. Brightening every
photo on its own would ruin the dark papers, so the shop chooses: ``brightness`` 0.6–1.8, 1 = as is.

One 256-entry curve, the same for R, G and B (the site's live preview, frontend
src/lib/wallpaperTone.ts, uses the same formula). With ``x = v/255`` and ``t = x·b``:

* ``b ≤ 1``: ``y = t`` (a plain gain, nothing clips).
* ``b > 1``: ``y = t`` up to the knee ``K = 0.8``; above it the highlights are eased in,
  ``y = K + (1−K)·(1 − exp(−(t−K)/(1−K)))``: never quite 1, so white is not clipped flat and the
  pattern's light detail stays; the slope is 1 on both sides of the knee (no kink).

``out = round(255·y)``. Deterministic: the picture is always recomputed from its base, never from
an already brightened copy (app.services.wallpaper_photo).
"""
from __future__ import annotations

import io
import math
from functools import lru_cache

from PIL import Image, ImageOps, UnidentifiedImageError

from app.services.wallpaper_optimize import OptimizedImage, _encode

BRIGHTNESS_MIN = 0.6
BRIGHTNESS_MAX = 1.8
KNEE = 0.8


def is_neutral(b: float | None) -> bool:
    """1 (or unset): the picture is the base as it is."""
    return b is None or abs(float(b) - 1.0) < 1e-3


def tone_value(x: float, b: float) -> float:
    """The curve on 0–1."""
    t = x * b
    if b <= 1 or t <= KNEE:
        return t
    return KNEE + (1 - KNEE) * (1 - math.exp(-(t - KNEE) / (1 - KNEE)))


@lru_cache(maxsize=64)
def _lut(b: float) -> tuple[int, ...]:
    return tuple(min(255, max(0, round(255 * tone_value(v / 255, b)))) for v in range(256))


def tone_lut(b: float) -> list[int]:
    return list(_lut(round(float(b), 4)))


def apply_brightness(data: bytes, b: float) -> OptimizedImage | None:
    """*data* with the curve applied, encoded like a stored picture (JPEG, or WebP when it has
    transparency; alpha untouched). None when the bytes cannot be read."""
    try:
        im = Image.open(io.BytesIO(data))
        im.load()
    except (UnidentifiedImageError, OSError, ValueError):
        return None
    im = ImageOps.exif_transpose(im)
    lut = tone_lut(b)
    if im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info):
        rgba = im.convert("RGBA")
        out = rgba.point(lut * 3 + list(range(256)))
    else:
        out = im.convert("RGB").point(lut * 3)
    return _encode(out)
