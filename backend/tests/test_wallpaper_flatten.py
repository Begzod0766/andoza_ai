"""«Fotoni tekislash»: a seller's photo of a wallpaper, evened out so it does not quilt on the wall.

Prod 2026-12-17, «Asl oboy» (Mening Do'konim): the photo has a bright strip just under its top
edge, a dark band below that, and darker left and right edges. The Studio repeats the picture
every metre, so those bands came back as a grid of puffy «pillows». The whole-sheet polynomial in
``clean_wallpaper`` is too stiff to follow bands that narrow; this step divides out the photo's
own low-frequency light instead. It changes a picture's large-scale light, so it is never automatic:
an admin or the seller switches it on for one wallpaper.

These pin, on a synthetic sheet whose truth is known: the edge bands go, the fine pattern stays,
the result tiles, and the same bytes in give the same bytes out.
"""
from __future__ import annotations

import io

import numpy as np
import pytest
from PIL import Image

from app.services.wallpaper_cleanup import CleanupError, flatten_photo
from app.services.wallpaper_optimize import optimize_wallpaper


def _jpeg(arr: np.ndarray, quality: int = 95) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(buf, "JPEG", quality=quality)
    return buf.getvalue()


def _decode(data: bytes) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(data)).convert("RGB"), dtype=np.float64)


def _pattern(h: int = 700, w: int = 800) -> np.ndarray:
    """A fine, light vine-like print: what the photo is of."""
    y, x = np.mgrid[0:h, 0:w]
    base = 175 + 18 * np.sin(x / 5.0) * np.cos(y / 7.0)
    return np.stack([base - 3, base, base], axis=-1)


def _shading(h: int, w: int) -> np.ndarray:
    """The light of the «Asl oboy» photo, as measured: +5 % strip 1–5 % below the top (~3.5 % wide),
    -4 % band 7–17 % below it, left and right 4 % of the sheet ~7 % darker."""
    yy = (np.arange(h) + 0.5) / h
    xx = (np.arange(w) + 0.5) / w
    row = 1 + 0.05 * np.exp(-(((yy - 0.03) / 0.02) ** 2)) - 0.04 * np.exp(-(((yy - 0.12) / 0.04) ** 2))
    col = 1 - 0.07 * (np.exp(-((xx / 0.02) ** 2)) + np.exp(-(((1 - xx) / 0.02) ** 2)))
    return row[:, None] * col[None, :]


def _shaded(truth: np.ndarray) -> np.ndarray:
    return truth * _shading(*truth.shape[:2])[..., None]


def _smooth_profile(img: np.ndarray, axis: int) -> np.ndarray:
    """Mean luminance along rows (axis=1) or columns (axis=0), smoothed past the fine print."""
    prof = img.mean(axis=2).mean(axis=axis)
    k = np.ones(15) / 15
    return np.convolve(np.pad(prof, 7, mode="edge"), k, mode="valid")


def test_the_edge_bands_go():
    src = _shaded(_pattern())
    before_rows = _smooth_profile(src, 1)
    assert np.ptp(before_rows) / before_rows.mean() > 0.06  # the bands are there to begin with
    out = _decode(flatten_photo(_jpeg(src)))
    rows, cols = _smooth_profile(out, 1), _smooth_profile(out, 0)
    assert np.ptp(rows) / rows.mean() < 0.02
    assert np.ptp(cols) / cols.mean() < 0.02


def test_a_colour_cast_in_part_of_the_photo_goes():
    """The «Asl oboy» photo is bluish in one corner and yellowish in another; repeated, the casts
    came back as tinted columns even with the light evened out."""
    src = _pattern()
    h, w = src.shape[:2]
    xx = (np.arange(w) + 0.5) / w
    cast = np.stack([1 - 0.06 * (xx < 0.3), np.ones(w), 1 + 0.04 * (xx < 0.3)], axis=-1)
    out = _decode(flatten_photo(_jpeg(src * cast[None, :, :])))
    blue_over_red = out[..., 2].mean(axis=0) / out[..., 0].mean(axis=0)
    left, right = blue_over_red[w // 20: w // 4].mean(), blue_over_red[w // 2: -w // 20].mean()
    assert abs(left - right) < 0.02


def test_the_fine_print_survives():
    truth = _pattern()
    out = _decode(flatten_photo(_jpeg(_shaded(truth))))
    h, w = out.shape[:2]
    a = out[h // 4: 3 * h // 4, w // 4: 3 * w // 4].mean(axis=2)
    b = truth[h // 4: 3 * h // 4, w // 4: 3 * w // 4].mean(axis=2)
    a, b = a - a.mean(), b - b.mean()
    assert (a * b).sum() / np.sqrt((a * a).sum() * (b * b).sum()) > 0.95
    # …at its own strength: the print is not flattened along with the light.
    assert 0.85 < a.std() / b.std() < 1.15


def test_the_overall_tone_stays():
    src = _shaded(_pattern())
    out = _decode(flatten_photo(_jpeg(src)))
    assert abs(out.mean() - src.mean()) < 3


def test_the_result_tiles():
    out = _decode(flatten_photo(_jpeg(_shaded(_pattern()))))
    inner = np.abs(np.diff(out, axis=0)).mean()
    assert np.abs(out[0] - out[-1]).mean() < 2.5 * inner
    inner = np.abs(np.diff(out, axis=1)).mean()
    assert np.abs(out[:, 0] - out[:, -1]).mean() < 2.5 * inner


def test_same_bytes_in_same_bytes_out():
    src = _jpeg(_shaded(_pattern()))
    assert flatten_photo(src) == flatten_photo(src)


def test_not_an_image_is_refused():
    with pytest.raises(CleanupError):
        flatten_photo(b"not an image")


def test_optimize_wallpaper_flattens_only_when_asked():
    src = _jpeg(_shaded(_pattern()))
    out = optimize_wallpaper(src, flatten=True)
    assert out is not None and (out.content_type, out.ext) == ("image/jpeg", "jpg")
    rows = _smooth_profile(_decode(out.data), 1)
    assert np.ptp(rows) / rows.mean() < 0.02
