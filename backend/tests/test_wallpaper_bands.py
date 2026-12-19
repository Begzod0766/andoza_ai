"""app.services.wallpaper_bands: when a new shop photo is evened out on its own, and when it is not.

Flattened only when it bands ≥ 5 %, is neither stripes nor a repeating motif, and the evened-out copy
bands at most 3/4 of what it did (prod 2026-12-18 «yengi»: 6.7 % → 9.0 %, so it was left alone).
"""
from __future__ import annotations

import io
from pathlib import Path

import pytest

from app.services.wallpaper_bands import (
    BAND_MIN_PCT,
    auto_flatten_verdict,
    band_strength,
    banding_repeats,
    stripe_axis,
)
from app.services.wallpaper_cleanup import flatten_photo
from tests import _band_images as img


def test_banded_photo_is_flattened():
    data = img.banded()
    v = auto_flatten_verdict(data, flatten_photo(data))
    assert v.flatten and v.reason == "flatten"
    assert v.before >= BAND_MIN_PCT and v.after < v.before * 0.5


def test_verdict_without_the_copy_says_worth_computing():
    v = auto_flatten_verdict(img.banded(), None)
    assert v.flatten and v.after is None


def test_even_photo_is_left_alone():
    data = img.even()
    assert band_strength(data) < BAND_MIN_PCT
    v = auto_flatten_verdict(data, flatten_photo(data))
    assert not v.flatten and v.reason == "even"


def test_stripes_are_found_both_ways():
    assert stripe_axis(img.stripes(vertical=True)) == "vertical"
    assert stripe_axis(img.stripes(vertical=False)) == "horizontal"
    for data in (img.banded(), img.even(), img.damask()):
        assert stripe_axis(data) is None


def test_stripes_are_left_alone_though_they_band():
    data = img.stripes()
    assert band_strength(data) >= BAND_MIN_PCT
    v = auto_flatten_verdict(data, flatten_photo(data))
    assert not v.flatten and v.reason == "stripes"


def test_ai_pattern_stripes_is_honoured():
    data = img.banded()
    v = auto_flatten_verdict(data, flatten_photo(data), ai_pattern="stripes")
    assert not v.flatten and v.reason == "stripes"
    assert auto_flatten_verdict(data, flatten_photo(data), ai_pattern="floral").flatten


def test_repeating_motif_is_left_alone():
    data = img.damask()
    assert band_strength(data) >= BAND_MIN_PCT and banding_repeats(data)
    assert not banding_repeats(img.banded())
    v = auto_flatten_verdict(data, flatten_photo(data))
    assert not v.flatten and v.reason == "motif"


def test_a_copy_that_bands_more_is_not_used():
    v = auto_flatten_verdict(img.banded(), img.worse())
    assert not v.flatten and v.reason == "no_gain"
    assert v.after > v.before


# Real shop photos from prod (2026-12-18), cut down to the 512 px the measurement works at.
_FIXTURES = Path(__file__).parent / "fixtures" / "wallpapers"


def _real(name: str) -> bytes:
    return (_FIXTURES / f"{name}.jpg").read_bytes()


def test_thin_straight_lines_are_stripes():
    """«yoʻl yoʻl»: long thin lines over a plaster texture. Its profile misses them (they are
    segments, and the specks swamp them); it bands 9.9 % and flattening took it to 4.7 %, so it
    used to be flattened. Its AI pattern word was "geometric", not "stripes"."""
    data = _real("yol_yol")
    assert stripe_axis(data) == "horizontal"
    v = auto_flatten_verdict(data, flatten_photo(data), ai_pattern="geometric")
    assert not v.flatten and v.reason == "stripes"


def test_the_same_lines_turned_upright_are_stripes_too():
    from PIL import Image

    im = Image.open(io.BytesIO(_real("yol_yol"))).transpose(Image.Transpose.ROTATE_90)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=90)
    assert stripe_axis(buf.getvalue()) == "vertical"


@pytest.mark.parametrize("name", ["vita_4247_2", "oleron_285652"])
def test_grained_photos_closest_to_the_line_rule_are_still_flattened(name):
    """The two shop photos nearest the thin-line rule (a vertical grain / grass): still flattened."""
    data = _real(name)
    assert stripe_axis(data) is None
    v = auto_flatten_verdict(data, flatten_photo(data))
    assert v.flatten and v.reason == "flatten"
