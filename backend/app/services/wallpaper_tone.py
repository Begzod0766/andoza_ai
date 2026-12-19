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

The shop rarely knows the right value (prod 2026-12-20: «home», a white marble, set to 0.85 and
turned grey), so the server suggests one (``auto_brightness``, spec 2026-12-20-wallpaper-auto-
brightness): the value that brings the photo's bright spots (luminance p95) to ``AUTO_TARGET``.
It only ever brightens (1.0–1.6, owner's decision 2026-12-20): a photo already that bright is left
as it is, since darkening a white paper turns it grey; darkening stays the shop's own slider.

A dark photo is left as it is too (prod 2026-12-20: «Ostima 98739 Male», p95 82, and the wooden
floors «Pol 46», «Yog'och 09-x», p95 118–148, all got 1.7–1.8 and came out washed-out): p95 does
not tell a dark paper from a white one photographed grey, so below ``AUTO_DARK_P95`` the photo is
taken at its word. Above it the suggestion stops at ``AUTO_MAX`` 1.6.
"""
from __future__ import annotations

import io
import math
from functools import lru_cache

import numpy as np

from PIL import Image, ImageOps, UnidentifiedImageError

from app.services.wallpaper_optimize import OptimizedImage, _encode

BRIGHTNESS_MIN = 0.6
BRIGHTNESS_MAX = 1.8
KNEE = 0.8

# Where the suggestion puts the photo's bright spots (luminance p95, 0–255): near white, but with
# room left for the paper's own light detail. Measured on prod (2026-12-20): «home» evened out, p95
# 247 → 1.0; «Almaty» evened out, p95 163 → 1.55.
AUTO_TARGET = 236.0
AUTO_PERCENTILE = 95
AUTO_STEP = 0.05
# The suggestion never darkens (owner 2026-12-20): its floor is 1, the slider's stays 0.6.
AUTO_MIN = 1.0
# Bright spots (luminance p95) darker than this: a dark or wooden paper, left as it is (1.0). From
# the prod measurement of 146 wallpapers (2026-12-20): the woods and floors reach p95 148 (and an
# unnamed screenshot 149), the grey-photographed light papers start at 155 («Jakon»; «Almaty» 164,
# «МОФ 4208-1» 165). 152 sits in the middle of that empty gap.
AUTO_DARK_P95 = 152.0
# The suggestion's ceiling (the slider's stays 1.8). Just above the threshold a photo needs 1.65;
# «Almaty» needs 1.55. 1.8 only ever went to the dark photos the threshold now leaves alone, and a
# mid-tone paper that slips above the threshold (the rejected «Pol naqshi», p95 157) is held at 1.6.
AUTO_MAX = 1.6
# Closer to 1 than this: the photo is left as it is.
AUTO_DEAD_BAND = 0.05
_AUTO_SIDE = 512  # measured on a copy this big: the percentile does not need every pixel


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


def _bright_spots(data: bytes) -> float:
    """The photo's luminance p95 (Rec. 601, 0–255), transparent pixels left out."""
    try:
        im = Image.open(io.BytesIO(data))
        im.load()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError("picture cannot be read") from exc
    im = ImageOps.exif_transpose(im)
    im.thumbnail((_AUTO_SIDE, _AUTO_SIDE))
    has_alpha = im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info)
    rgba = np.asarray(im.convert("RGBA"), dtype=np.float64)
    lum = 0.299 * rgba[..., 0] + 0.587 * rgba[..., 1] + 0.114 * rgba[..., 2]
    if has_alpha:
        lum = lum[rgba[..., 3] > 0]
    if lum.size == 0:
        raise ValueError("picture is fully transparent")
    return float(np.percentile(lum, AUTO_PERCENTILE))


def _value_for(p: float) -> float:
    """The continuous brightness that takes *p* (0–255) to AUTO_TARGET through the curve, clamped.

    Already that bright: 1, never darker (AUTO_MIN). Brightening is searched on the eased curve,
    which rises with b above 1."""
    if p <= 0:
        return BRIGHTNESS_MAX
    if p >= AUTO_TARGET:
        return AUTO_MIN
    x = p / 255
    if tone_value(x, BRIGHTNESS_MAX) * 255 <= AUTO_TARGET:
        return BRIGHTNESS_MAX
    lo, hi = 1.0, BRIGHTNESS_MAX
    for _ in range(50):
        mid = (lo + hi) / 2
        if tone_value(x, mid) * 255 < AUTO_TARGET:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def auto_brightness(data: bytes) -> float:
    """The suggested brightness for a photo: its bright spots (luminance p95) brought to
    AUTO_TARGET, on the slider's grid (0.05 steps), 1.0–AUTO_MAX: it never darkens; 1.0 when that
    is closer to 1 than 0.05, and 1.0 for a dark photo (p95 under AUTO_DARK_P95). Raises
    ValueError when the bytes cannot be read."""
    p = _bright_spots(data)
    if p < AUTO_DARK_P95:
        return 1.0
    b = _value_for(p)
    if abs(b - 1.0) < AUTO_DEAD_BAND:
        return 1.0
    stepped = math.floor(b / AUTO_STEP + 0.5) * AUTO_STEP
    return round(min(AUTO_MAX, max(AUTO_MIN, stepped)), 2)
