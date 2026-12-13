"""A thin plain frame round a wallpaper picture is cut off before it is stored: tiled on the
wall it came back as a line every roll width (prod 2026-12-13, «Bryant oltin to'r naqsh»)."""
from __future__ import annotations

import io

import numpy as np
from PIL import Image

from app.services.wallpaper_frame import frame_box, without_frame
from app.services.wallpaper_optimize import optimize_wallpaper


def _pattern(w: int, h: int, seed: int = 3) -> np.ndarray:
    """A busy beige pattern, like a damask: no flat line anywhere."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w]
    base = 170 + 40 * np.sin(xx / 7.0) * np.cos(yy / 9.0)
    px = np.stack([base, base * 0.95, base * 0.85], axis=-1) + rng.normal(0, 12, (h, w, 3))
    return np.clip(px, 0, 255)


def _img(a: np.ndarray) -> Image.Image:
    return Image.fromarray(a.astype(np.uint8), "RGB")


def test_a_white_margin_on_two_sides_is_cut_off():
    a = _pattern(400, 300)
    a[:, :5] = 252
    a[:, -7:] = 252
    assert frame_box(_img(a)) == (5, 0, 393, 300)


def test_a_grey_line_on_top_is_cut_off():
    a = _pattern(300, 300)
    a[:2] = 120
    assert frame_box(_img(a)) == (0, 2, 300, 300)


def test_a_busy_pattern_keeps_its_edges():
    assert frame_box(_img(_pattern(300, 300))) is None


def test_a_plain_texture_keeps_its_edges():
    """All of it is flat, so its edge is not a frame (a plain plaster or a white paper)."""
    a = np.full((300, 300, 3), 236.0)
    a += np.random.default_rng(1).normal(0, 1.5, a.shape)
    assert frame_box(_img(a)) is None


def test_a_wide_plain_band_is_part_of_the_picture():
    """Deeper than a thin frame: a stripe of the design, left alone."""
    a = _pattern(300, 300)
    a[:, :60] = 250
    assert frame_box(_img(a)) is None


def test_a_tiny_picture_is_left_whole():
    a = np.zeros((4, 4, 3))
    a[0] = 255
    assert without_frame(_img(a)) is None


def test_the_stored_copy_of_a_small_framed_jpeg_has_no_frame():
    """A small JPEG used to be stored as sent; with a frame it is re-encoded without it."""
    a = _pattern(400, 300)
    a[:, :6] = 253
    buf = io.BytesIO()
    _img(a).save(buf, "JPEG", quality=92)
    out = optimize_wallpaper(buf.getvalue())
    assert out is not None and out.content_type == "image/jpeg"
    assert Image.open(io.BytesIO(out.data)).size == (394, 300)


def test_a_small_unframed_jpeg_is_still_stored_as_sent():
    buf = io.BytesIO()
    _img(_pattern(400, 300)).save(buf, "JPEG", quality=92)
    assert optimize_wallpaper(buf.getvalue()) is None
