"""The scanned current finish (designState.existingFinish) and the demolition suggestions are never
priced; only what the client ticks (designState.demolition) is, and a tile strip goes only as high
as the old tile (demolition.wallStripHeightMm)."""
from __future__ import annotations

from dataclasses import asdict
from types import SimpleNamespace

import pytest

from app.services import norm_overrides as no
from app.services.smeta import compute_estimate

WALL_TILE = "Ish: devordan eski plitkani ko'chirish"
WALL_FINISH = "Ish: devordan eski oboy yoki bo'yoqni olib tashlash"
DEBRIS = "Qurilish chiqindisini olib chiqish"

EXISTING = {
    "analyzedAt": "2026-12-10T10:00:00Z",
    "walls": {"ALL": {"kind": "oboy", "color": "#d9c9a8"}, "A": {"kind": "tile", "color": "#ffffff", "tileHeightMm": 1500}},
    "floor": {"type": "laminate", "color": "#a0764a"},
}


@pytest.fixture(autouse=True)
def _no_overrides():
    no.set_overrides({})
    yield
    no.set_overrides({})


def _room(state: dict | None = None) -> SimpleNamespace:
    door = {"type": "eshik", "width": 0.9, "height": 2.0}
    walls = [{"id": "A", "length": 3.0, "elements": [door]}, {"id": "B", "length": 4.0, "elements": []}]
    return SimpleNamespace(
        id="r1", name="Yotoqxona", room_type="bedroom",
        ceiling_h=2.7, floor_area=12.0, net_wall_area=30.0, perimeter=14.0, openings_count=1,
        geometry={"walls": walls}, surfaces={}, state={"designState": state or {}},
    )


def _est(state):
    return compute_estimate(_room(state), {}, {}, current_state="tayyor", catalog={})


def _by_label(est):
    return {ln.label: ln for ln in est.lines}


def test_estimate_same_with_or_without_existing_finish():
    ticked = {"demolition": {"walls": {"A": "tile"}, "floor": "board"}}
    a, b = _est(ticked), _est({**ticked, "existingFinish": EXISTING})
    assert [asdict(ln) for ln in a.lines] == [asdict(ln) for ln in b.lines]
    assert a.total_uzs == b.total_uzs
    c, d = _est({}), _est({"existingFinish": EXISTING})
    assert [asdict(ln) for ln in c.lines] == [asdict(ln) for ln in d.lines]
    assert c.total_uzs == d.total_uzs


def test_suggestions_alone_are_not_priced():
    lines = _by_label(_est({"demolitionSuggestions": {"walls": {"A": "tile", "B": "paint_wallpaper"}, "floor": "tile", "dismissed": []}}))
    assert not {WALL_TILE, WALL_FINISH, DEBRIS} & set(lines)
    assert not [ln for ln in lines.values() if ln.category in ("demontaj", "chiqindi")]


def test_ticked_strip_is_priced():
    lines = _by_label(_est({"demolition": {"walls": {"B": "tile"}}}))
    assert lines[WALL_TILE].qty == pytest.approx(4.0 * 2.7)
    assert DEBRIS in lines


def test_tile_strip_priced_to_its_height():
    lines = _by_label(_est({"demolition": {"walls": {"A": "tile"}, "wallStripHeightMm": {"A": 1500}}}))
    # 3 m × 1.5 m band − the door's part below 1.5 m (0.9 × 1.5)
    assert lines[WALL_TILE].qty == pytest.approx(3.0 * 1.5 - 0.9 * 1.5)


def test_tile_strip_height_falls_back_to_all_and_is_clamped():
    st = {"demolition": {"walls": {"B": "tile"}, "wallStripHeightMm": {"ALL": 100}}}
    assert _by_label(_est(st))[WALL_TILE].qty == pytest.approx(4.0 * 0.3)  # never under 30 cm
    st = {"demolition": {"walls": {"B": "tile"}, "wallStripHeightMm": {"ALL": 9000}}}
    assert _by_label(_est(st))[WALL_TILE].qty == pytest.approx(4.0 * 2.7)  # never past the ceiling


def test_strip_without_height_is_full_wall():
    lines = _by_label(_est({"demolition": {"walls": {"A": "tile"}}}))
    assert lines[WALL_TILE].qty == pytest.approx(3.0 * 2.7 - 0.9 * 2.0)


def test_height_does_not_touch_wallpaper_strip():
    st = {"demolition": {"walls": {"A": "paint_wallpaper"}, "wallStripHeightMm": {"A": 1500}}}
    assert _by_label(_est(st))[WALL_FINISH].qty == pytest.approx(3.0 * 2.7 - 0.9 * 2.0)
