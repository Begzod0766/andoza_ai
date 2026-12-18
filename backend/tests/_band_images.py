"""Synthetic wallpaper photos for the band measurements (shared by the auto-flatten tests)."""
from __future__ import annotations

import io

import numpy as np
from PIL import Image

H, W = 400, 500
_y, _x = np.mgrid[0:H, 0:W]
_yy = (np.arange(H) + 0.5) / H
_PRINT = 175 + 15 * np.sin(_x / 5.0) * np.cos(_y / 7.0)


def jpeg(a: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(np.clip(np.stack([a] * 3, -1), 0, 255).astype(np.uint8)).save(buf, "JPEG", quality=95)
    return buf.getvalue()


def banded() -> bytes:
    """A small print photographed with a bright strip under the top edge and a darker one below."""
    light = 1 + 0.05 * np.exp(-(((_yy - 0.03) / 0.02) ** 2)) - 0.04 * np.exp(-(((_yy - 0.12) / 0.04) ** 2))
    return jpeg(_PRINT * light[:, None])


def even() -> bytes:
    """The same print, evenly lit."""
    return jpeg(_PRINT)


def stripes(vertical: bool = True) -> bytes:
    """Broad stripes, 10 repeats, with a little noise (the print, not the light)."""
    rng = np.random.default_rng(0)
    t = _x if vertical else _y
    return jpeg(170 + 30 * np.sign(np.sin(t * 2 * np.pi / 50)) + rng.normal(0, 4, (H, W)))


def damask() -> bytes:
    """A large motif repeating both ways: it bands, but the banding is the print."""
    return jpeg(175 + 35 * ((np.sin(_x * 2 * np.pi / 120) * np.sin(_y * 2 * np.pi / 160)) > 0.3))


def worse() -> bytes:
    """Bands much stronger than banded()'s: stands in for a flattening that made it worse."""
    light = 1 + 0.15 * np.exp(-(((_yy - 0.5) / 0.05) ** 2))
    return jpeg(_PRINT * light[:, None])
