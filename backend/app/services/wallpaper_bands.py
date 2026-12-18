"""How strongly a wallpaper photo bands, whether it is a striped print, and whether to even it out.

A shop's photo of a roll is often lit in bands (a bright strip under one edge, darker sides). Every
repeat on the wall brings the bands back, and the wall looks quilted. «Fotoni tekislash»
(app.services.wallpaper_photo) divides that light out. This module measures it, for the one-off
script (scripts/wallpaper_flatten.py) and for the automatic pass on a new upload
(app.tasks.wallpaper_flatten):

* ``band_strength``: the spread of the photo's row and column light, in % of its mean.
* ``stripe_axis``: the print itself is stripes (one direction, repeating), or long thin straight
  lines running one way (prod «yoʻl yoʻl» and «yengi», lines over a plaster texture): evening the
  light out takes them away or makes the photo worse, so such a photo is never flattened
  automatically.
* ``banding_repeats``: the banding repeats across the sheet, so it is the print's own big motif
  (a damask), not the light: left alone too.
* ``auto_flatten_verdict``: the rule for a new upload. Flatten only when the photo bands at least
  ``BAND_MIN_PCT`` %, is neither stripes nor a repeating motif, and the evened-out copy bands at most ``KEEP_SHARE`` of what
  it did (prod 2026-12-18, «yengi»: 6.7 % → 9.0 % after flattening, so it was left as it was).
"""
from __future__ import annotations

import io
from dataclasses import dataclass

import numpy as np
from PIL import Image

# A photo banding less than this looks even on the wall (prod 2026-12-18: 31 of 45 shop
# wallpapers were at or above it, and those were the ones that looked quilted).
BAND_MIN_PCT = 5.0
# The evened-out copy must band at most this share of the original, or it is not worth it.
KEEP_SHARE = 0.75

# Stripes: the profile across them explains this share of the picture's own variation...
_STRIPE_MIN_EXPLAINED = 0.45
# ...repeats (autocorrelation peak at a lag of at most a third of the side, i.e. 3+ repeats)...
_STRIPE_MIN_REPEAT = 0.5
# ...and is clearly stronger than the profile the other way.
_STRIPE_MIN_RATIO = 2.0
# A banding profile that repeats this well is the print's motif (two light bands reach ~0.5).
_MOTIF_MIN_REPEAT = 0.6
_WORK_SIDE = 512

# Thin straight lines one way (``_line_kept``): the print's fine detail (the picture minus its blur
# over 1/32 of the side), averaged along a run of half the side, keeps at least this share of its
# variation along the lines... (prod 2026-12-18, 46 shop wallpapers: «yoʻl yoʻl» 0.132, «yengi»
# 0.198, «Oboy 2» 0.296; the highest of the rest 0.114 «Вита 4247-2», 0.096 «Oleron 285652»)
_LINES_MIN_KEPT = 0.12
# ...and this many times what it keeps across them (yoʻl yoʻl 5.5, Вита 3.2: a texture with a
# grain keeps a fair share both ways).
_LINES_MIN_RATIO = 4.0


def _gray(data: bytes) -> np.ndarray:
    im = Image.open(io.BytesIO(data)).convert("L")
    return np.asarray(im, dtype=np.float64)


def _band_profiles(y: np.ndarray) -> list[np.ndarray]:
    """Row and column light, each smoothed over 1/40 of its side (the print's strokes drop out)."""
    out = []
    for prof in (y.mean(axis=1), y.mean(axis=0)):
        n = max(3, len(prof) // 40) | 1
        out.append(np.convolve(np.pad(prof, n // 2, mode="edge"), np.ones(n) / n, mode="valid"))
    return out


def _strength(sm: np.ndarray) -> float:
    return float(np.ptp(sm) / max(sm.mean(), 1.0) * 100)


def band_strength(data: bytes) -> float:
    """How strongly a picture bands, in % of its mean: the spread of its row and column light.

    Rows (and columns) are averaged, then smoothed over 1/40 of the side so the print's own
    strokes drop out; what is left is the light that comes back as a line every repeat.
    """
    return max(_strength(sm) for sm in _band_profiles(_gray(data)))


def banding_repeats(data: bytes) -> bool:
    """The banding is the print's own large motif (a damask, a big check), not the light.

    A photo's light comes in one or two bands; a print's motif repeats across the sheet. So when
    a profile that bands at least ``BAND_MIN_PCT`` % also repeats (autocorrelation, after its
    slow trend is taken out, of ``_MOTIF_MIN_REPEAT`` or more at 3+ repeats), it is left alone.
    """
    for sm in _band_profiles(_gray(data)):
        if _strength(sm) < BAND_MIN_PCT:
            continue
        if _repeat(sm - _smooth(sm, len(sm) // 6)) >= _MOTIF_MIN_REPEAT:
            return True
    return False


def _smooth(p: np.ndarray, n: int) -> np.ndarray:
    n = max(1, n) | 1
    return np.convolve(np.pad(p, n // 2, mode="reflect"), np.ones(n) / n, mode="valid")


def _repeat(p: np.ndarray) -> float:
    """How well *p* repeats: its highest autocorrelation at a lag of at most 1/3 of its length
    (3+ repeats), counted only past the first dip, so a smooth profile's closeness to itself
    at a small shift is not taken for a repeat."""
    p = p - p.mean()
    denom = float((p * p).sum())
    n = len(p)
    if denom <= 1e-9 or n < 30:
        return 0.0
    ac = np.array([float((p[:-lag] * p[lag:]).sum()) / denom for lag in range(1, n // 3 + 1)])
    dips = np.flatnonzero((ac[1:-1] < ac[:-2]) & (ac[1:-1] <= ac[2:]))
    if len(dips) == 0:
        return 0.0
    return float(max(0.0, ac[dips[0] + 1:].max(initial=0.0)))


def _work_gray(data: bytes) -> np.ndarray:
    """The picture's luminance, no bigger than ``_WORK_SIDE`` (box-averaged down)."""
    y = _gray(data)
    h, w = y.shape
    scale = min(1.0, _WORK_SIDE / max(h, w))
    if scale < 1.0:
        im = Image.fromarray(y.astype(np.float32), "F").resize(
            (max(2, round(w * scale)), max(2, round(h * scale))), Image.Resampling.BOX
        )
        y = np.asarray(im, dtype=np.float64)
    return y


def _box(a: np.ndarray, n: int, axis: int) -> np.ndarray:
    """*a* averaged over a run of *n* (odd) along *axis*, edges mirrored."""
    n = max(1, n) | 1
    pad = [(0, 0), (0, 0)]
    pad[axis] = (n // 2, n // 2)
    c = np.cumsum(np.pad(a, pad, mode="reflect"), axis=axis, dtype=np.float64)
    c = np.concatenate([np.zeros_like(np.take(c, [0], axis=axis)), c], axis=axis)
    m = c.shape[axis]
    return (np.take(c, range(n, m), axis=axis) - np.take(c, range(0, m - n), axis=axis)) / n


def _line_kept(y: np.ndarray) -> dict[str, float]:
    """How much of the fine detail survives a long average along each direction.

    Long straight lines survive an average along themselves and vanish across; a texture's specks,
    a floral's curves and a photo's light do not survive it either way.
    """
    m = min(y.shape)
    r = max(2, m // 32)
    detail = y - _box(_box(y, 2 * r + 1, 0), 2 * r + 1, 1)
    total = float(detail.var())
    if total <= 1e-6:
        return {"horizontal": 0.0, "vertical": 0.0}
    run = m // 2
    return {
        "horizontal": float(_box(detail, run, 1).var()) / total,  # along x: horizontal lines
        "vertical": float(_box(detail, run, 0).var()) / total,
    }


def stripe_axis(data: bytes) -> str | None:
    """"vertical" or "horizontal" when the print is stripes running that way, else None.

    Two kinds count. Broad stripes: the light is taken out first (the profile minus its own
    average over 1/6 of the side), so a photo's one or two bright bands do not count; stripes
    repeat across the whole sheet, and the profile across them carries most of the picture's
    variation, which a floral or damask print's does not. Thin lines: long straight lines one way
    over a busy ground (``_line_kept``), which the profile misses because they are segments,
    not full-width, and the ground's specks swamp them.
    """
    y = _work_gray(data)
    kept = _line_kept(y)
    for name, other in (("vertical", "horizontal"), ("horizontal", "vertical")):
        if kept[name] >= _LINES_MIN_KEPT and kept[name] >= _LINES_MIN_RATIO * kept[other]:
            return name
    total = float(y.var())
    if total <= 1e-6:
        return None
    found: dict[str, tuple[float, float]] = {}
    for axis, name in ((0, "vertical"), (1, "horizontal")):
        prof = y.mean(axis=axis)  # axis 0: one value per column → vertical stripes
        detrended = prof - _smooth(prof, len(prof) // 6)
        explained = float(detrended.var()) / total
        found[name] = (explained, _repeat(detrended))
    for name, other in (("vertical", "horizontal"), ("horizontal", "vertical")):
        explained, repeat = found[name]
        if (
            explained >= _STRIPE_MIN_EXPLAINED
            and repeat >= _STRIPE_MIN_REPEAT
            and explained >= _STRIPE_MIN_RATIO * found[other][0]
        ):
            return name
    return None


@dataclass(frozen=True)
class Verdict:
    flatten: bool
    reason: str  # flatten | even | stripes | motif | no_gain
    before: float
    after: float | None = None


def auto_flatten_verdict(data: bytes, flat: bytes | None, *, ai_pattern: str | None = None) -> Verdict:
    """Whether a new upload's photo (*data*) should be replaced by its evened-out copy (*flat*).

    *flat* may be None when the caller has not computed it yet: the verdict then stops before
    the comparison (``reason == "flatten"`` means "worth computing and comparing").
    """
    before = band_strength(data)
    if ai_pattern == "stripes" or stripe_axis(data) is not None:
        return Verdict(False, "stripes", before)
    if before < BAND_MIN_PCT:
        return Verdict(False, "even", before)
    if banding_repeats(data):
        return Verdict(False, "motif", before)
    if flat is None:
        return Verdict(True, "flatten", before)
    after = band_strength(flat)
    if after > before * KEEP_SHARE:
        return Verdict(False, "no_gain", before, after)
    return Verdict(True, "flatten", before, after)
