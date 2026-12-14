"""Make a 360 render meet itself where its left and right edges join.

An equirectangular picture wraps: the last column is next to the first. The
panorama we send for rendering does (its edges are the same view of the room), but the
render service paints the picture as a flat image and does not know the edges
touch, so what comes back differs between its left and right edge: a ceiling that is
white on one side and grey on the other. In the viewer that is a straight vertical line
through the room, wherever the edges meet.

The fix has two parts. The tone: for each row, how much brighter or redder the right
edge is than the left edge, smoothed over the rows so it follows light and not detail, is
shared out between the two edges and faded to nothing over a band of the picture on
either side. The two edges then meet at the same colour, and nothing further than the
band from the join is touched. Then what differs across the join anyway (the render may draw
a slightly different floor or object at each end) is softened: a narrow strip on either
side of the join is blended with a horizontal blur of itself, so a hard line becomes a short
gradient. Nothing is moved or invented; further than that strip from the join the picture
is as it was.

A picture that is not a 2:1 panorama, one that already meets itself, and one that cannot
be read are returned exactly as they came in.

That fixes the tone, not the shapes: a ceiling cove drawn at one height on the left edge and
another on the right is still a broken line. So the panorama is also sent padded
(``pad_for_wrap``): a strip from its left edge is added after its right edge, and the render
service paints that strip carrying on from the right edge, as it does any part of a picture.
What comes back holds the start of the room twice: at its left edge, and again after the
right edge, there drawn continuous with it. ``unwrap_padded`` lays the second over the first:
it cuts between them along the path, down the rows, where the two differ least (so a cove or a
floor line crosses the cut where both drew it alike), blends a few columns either side of the
cut, and drops the rest of the padding. The right edge then meets the left edge through the
very pixels drawn next to it, and the one place where two drawings join lies inside the
strip, where they show the same thing.
"""
from __future__ import annotations

import io

import numpy as np
from PIL import Image

# A panorama is 2:1; allow for a resize that was a pixel or two off.
_MIN_ASPECT, _MAX_ASPECT = 1.9, 2.1
# Mean per-channel difference (0-255) between the edges below which nothing is done:
# JPEG noise and the content itself differ by about this much on a seamless picture.
_NEGLIGIBLE = 3.0
# How wide the edge strip that is compared is, and how far the fade reaches, as a
# share of the picture's width.
_EDGE_SHARE = 0.006
_FADE_SHARE = 0.22
# The blur that softens the join: its radius, and how far from the join it is blended in
# (both as a share of the width).
_BLUR_SHARE = 0.012
_BLEND_SHARE = 0.03


def _smooth_rows(values: np.ndarray, radius: int) -> np.ndarray:
    """Box-average a (rows, 3) array down its rows, edges repeated."""
    padded = np.pad(values, ((radius, radius), (0, 0)), mode="edge")
    kernel = np.ones(2 * radius + 1, dtype=np.float32) / (2 * radius + 1)
    return np.stack([np.convolve(padded[:, c], kernel, mode="valid") for c in range(values.shape[1])], axis=1)


def _smoothstep(t: np.ndarray) -> np.ndarray:
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _soften_join(pixels: np.ndarray) -> np.ndarray:
    """Blend a strip around the wrap join with a horizontal box blur of itself, strongest at the join."""
    height, width, _ = pixels.shape
    radius = max(2, round(width * _BLUR_SHARE))
    reach = max(radius, round(width * _BLEND_SHARE))
    centre = width // 2
    rolled = np.roll(pixels, centre, axis=1)  # the join is now between columns centre-1 and centre
    lo, hi = centre - reach - radius, centre + reach + radius
    window = rolled[:, lo:hi]
    padded = np.pad(window, ((0, 0), (radius, radius + 1), (0, 0)), mode="edge")
    sums = np.cumsum(padded, axis=1, dtype=np.float64)
    sums = np.concatenate([np.zeros((height, 1, 3)), sums], axis=1)
    blurred = ((sums[:, 2 * radius + 1 + 1:] - sums[:, 1:-(2 * radius + 1)]) / (2 * radius + 1))[:, : window.shape[1]]
    distance = np.abs(np.arange(lo, hi, dtype=np.float32) + 0.5 - centre)  # to the join, in columns
    weight = _smoothstep(1.0 - distance / reach)[None, :, None].astype(np.float32)
    rolled[:, lo:hi] = window * (1.0 - weight) + blurred.astype(np.float32) * weight
    return np.roll(rolled, -centre, axis=1)


# How much of the panorama's width is added as padding. A wider strip gives the cut more room;
# it also makes the picture wider, so the render's fixed pixel budget is shared by more of it.
PAD_SHARE = 0.2
# A reply whose shape is further than this from what was sent was cropped or reshaped, so the
# padding cannot be found in it.
_SHAPE_SLACK = 0.04
# The part of the padding the cut may run through (as shares of it): it keeps clear of the
# start, where the second drawing still leans on the right edge, and of the end, where it
# was drawn with nothing beyond it.
_CUT_FROM, _CUT_TO = 0.3, 0.8


def _decode(data: bytes) -> np.ndarray:
    with Image.open(io.BytesIO(data)) as opened:
        return np.asarray(opened.convert("RGB"), dtype=np.float32)


def _jpeg(pixels: np.ndarray, quality: int) -> bytes:
    out = io.BytesIO()
    Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8)).save(out, format="JPEG", quality=quality, optimize=True)
    return out.getvalue()


def is_panorama(width: int, height: int) -> bool:
    return height > 0 and _MIN_ASPECT <= width / height <= _MAX_ASPECT


def pad_for_wrap(data: bytes, *, share: float = PAD_SHARE, quality: int = 92) -> tuple[bytes, float] | None:
    """The panorama with a strip of its left edge added after its right edge, as JPEG, and the
    share of the width that strip is. None for a picture that is not a 2:1 panorama, or cannot be read."""
    try:
        pixels = _decode(data)
    except Exception:
        return None
    height, width, _ = pixels.shape
    if not is_panorama(width, height):
        return None
    pad = max(1, round(width * share))
    return _jpeg(np.concatenate([pixels, pixels[:, :pad]], axis=1), quality), pad / width


def _cheapest_cut(cost: np.ndarray) -> np.ndarray:
    """The column, per row, of the path down *cost* (rows, cols) with the least total, moving at
    most one column from a row to the next."""
    rows, cols = cost.shape
    total = cost.copy()
    step = np.zeros((rows, cols), dtype=np.int8)
    for y in range(1, rows):
        prev = total[y - 1]
        left = np.concatenate([[np.inf], prev[:-1]])
        right = np.concatenate([prev[1:], [np.inf]])
        options = np.stack([left, prev, right])
        choice = options.argmin(axis=0)
        total[y] += options[choice, np.arange(cols)]
        step[y] = choice.astype(np.int8) - 1
    path = np.empty(rows, dtype=np.int64)
    path[-1] = int(total[-1].argmin())
    for y in range(rows - 1, 0, -1):
        path[y - 1] = path[y] + step[y, path[y]]
    return path


def unwrap_padded(data: bytes, share: float, *, quality: int = 95) -> bytes:
    """A render of a ``pad_for_wrap`` panorama, back to 2:1 with its padding laid over its left
    edge. A reply that is not the shape that was sent (the service cropped it) loses only the
    padding's place: its left 2:1 part is kept. One that cannot be read is returned as it came."""
    try:
        pixels = _decode(data)
    except Exception:
        return data
    height, width, _ = pixels.shape
    expected = 2.0 * (1.0 + share)
    if abs(width / height - expected) > _SHAPE_SLACK * expected:
        return _jpeg(pixels[:, : min(width, 2 * height)], quality)

    core = round(width / (1.0 + share))
    pad = width - core
    first = pixels[:, :pad]  # the start of the room, at the left edge
    again = pixels[:, core:]  # the same, drawn carrying on from the right edge

    # Bring the second drawing's tone to the first's, row by row and smoothed so it follows the
    # light, not the detail; nothing at the wrap edge itself (it must stay as drawn, to meet the
    # right edge), all of it by where the cut may start.
    delta = _smooth_rows((first - again).mean(axis=1), max(2, height // 25))
    x = np.arange(pad, dtype=np.float32)
    ramp = _smoothstep(x / max(1.0, _CUT_FROM * pad))
    again = again + delta[:, None, :] * ramp[None, :, None]

    lo, hi = int(_CUT_FROM * pad), max(int(_CUT_FROM * pad) + 1, int(_CUT_TO * pad))
    difference = np.abs(first - again).sum(axis=2)
    cost = _smooth_rows(difference[:, lo:hi], 2)
    cut = lo + _cheapest_cut(cost)  # per row: left of it the second drawing, right of it the first

    feather = max(2.0, pad * 0.04)
    weight_first = _smoothstep((x[None, :] - cut[:, None] + feather) / (2 * feather))[:, :, None]
    joined = again * (1.0 - weight_first) + first * weight_first

    result = pixels[:, :core].copy()
    result[:, :pad] = joined
    if core != 2 * height:  # the reply's sides were rounded: back to exactly 2:1
        image = Image.fromarray(np.clip(result, 0, 255).astype(np.uint8)).resize((2 * height, height), Image.LANCZOS)
        result = np.asarray(image, dtype=np.float32)
    return _jpeg(result, quality)


def edge_difference(image: np.ndarray) -> float:
    """How far apart the two edges are, mean absolute difference over rows and channels (0-255)."""
    k = max(2, round(image.shape[1] * _EDGE_SHARE))
    return float(np.abs(image[:, -k:].mean(axis=1) - image[:, :k].mean(axis=1)).mean())


def make_wrap_seamless(data: bytes, *, quality: int = 95) -> bytes:
    """The picture with its edges' tone matched, as JPEG; *data* itself when there is nothing to do."""
    try:
        with Image.open(io.BytesIO(data)) as opened:
            image = opened.convert("RGB")
        height, width = image.height, image.width
        if not is_panorama(width, height):
            return data

        pixels = np.asarray(image, dtype=np.float32)
        if edge_difference(pixels) < _NEGLIGIBLE:
            return data

        k = max(2, round(width * _EDGE_SHARE))
        delta = pixels[:, -k:].mean(axis=1) - pixels[:, :k].mean(axis=1)  # (rows, 3): right minus left
        delta = _smooth_rows(delta, max(2, height // 25))

        band = max(8, round(width * _FADE_SHARE))
        x = np.arange(band, dtype=np.float32)
        toward_join = _smoothstep(x / band)  # 0 at the band's inner end, 1 at the edge
        # Right edge: take half of the difference off, most at the edge itself. Left edge: put it on.
        pixels[:, width - band:] -= 0.5 * delta[:, None, :] * toward_join[None, ::1, None]
        pixels[:, :band] += 0.5 * delta[:, None, :] * toward_join[None, ::-1, None]

        pixels = _soften_join(pixels)

        out = io.BytesIO()
        Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8)).save(out, format="JPEG", quality=quality, optimize=True)
        return out.getvalue()
    except Exception:  # unreadable, truncated, anything: keep the picture we were given
        return data
