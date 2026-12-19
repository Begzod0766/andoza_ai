"""Find a thin frame round a wallpaper picture so it can be cut off before the Studio tiles it.

A picture saved off a shop page often carries a strip of plain colour along an edge: a white
margin, a grey border line. The Studio repeats the picture across the wall (one picture per roll
width), so that strip comes back as a line every repeat (prod 2026-12-13: «Bryant oltin to'r
naqsh», «York oboyi», «Oboy 35», «Oboy 19», «Yumshoq arkalar»).

A side has a frame when its outermost rows (or columns) are one flat colour, at most
``MAX_SHARE`` of that side deep, and that colour is not the colour just inside them. A plain
texture (all of it flat) or a pattern whose edge just happens to be quiet keeps its edges.

Pure (numpy and Pillow); the same picture always gives the same box.
"""
from __future__ import annotations

import numpy as np
from PIL import Image

# A frame is thin: deeper than this share of its side is part of the picture.
MAX_SHARE = 0.04
# A line is flat when no channel varies along it by more than this (0-255 std).
_FLAT_STD = 8.0
# Lines of one frame stay within this of its outermost line (per channel mean).
_SAME_MEAN = 8.0
# The frame's colour differs from the picture just inside by at least this.
_DIFF_MEAN = 4.0
# The picture inside it is compared over this share of the side (at least 4 lines).
_INNER_SHARE = 0.03
# Pictures smaller than this on either side are left whole.
MIN_SIDE = 32


def _depth(a: np.ndarray, side: str) -> int:
    """How many lines deep the frame on *side* ('t', 'b', 'l' or 'r') is; 0 for none."""
    h, w, _ = a.shape
    n = h if side in "tb" else w
    limit = max(1, int(n * MAX_SHARE))

    def line(i: int) -> np.ndarray:
        if side == "t":
            return a[i]
        if side == "b":
            return a[h - 1 - i]
        if side == "l":
            return a[:, i]
        return a[:, w - 1 - i]

    first = line(0).mean(axis=0)
    k = 0
    while k <= limit:
        cur = line(k)
        if cur.std(axis=0).max() > _FLAT_STD or np.abs(cur.mean(axis=0) - first).max() > _SAME_MEAN:
            break
        k += 1
    if k == 0 or k > limit:
        return 0
    inner = np.concatenate([line(i) for i in range(k, min(n, k + max(4, int(n * _INNER_SHARE))))])
    if np.abs(inner.mean(axis=0) - first).max() < _DIFF_MEAN:
        return 0
    return k


def frame_box(im: Image.Image) -> tuple[int, int, int, int] | None:
    """The crop box (left, top, right, bottom) inside a frame, or None when there is none."""
    w, h = im.size
    if min(w, h) < MIN_SIDE:
        return None
    a = np.asarray(im.convert("RGB"), dtype=np.float32)
    t, b, l, r = (_depth(a, s) for s in "tblr")
    if not (t or b or l or r):
        return None
    return (l, t, w - r, h - b)


def without_frame(im: Image.Image) -> Image.Image | None:
    """*im* with its frame cut off, or None when it has none."""
    box = frame_box(im)
    return im.crop(box) if box else None
