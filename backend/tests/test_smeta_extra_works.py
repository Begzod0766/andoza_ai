"""Demolition, screed and debris (2026-12-06, part C): what the client ticks in the studio's
«Demontaj» stage (designState.demolition) and the floor's «Styajka kerak» (designState.screed).
Priced from extra_works_norms.json, which the admin can override."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.services import norm_overrides as no
from app.services.smeta import compute_estimate
from app.services.smeta_groups import group_key_for
from app.services.smeta_text import localize_label

N = no.base("extra_works")

WALL_FINISH = "Ish: devordan eski oboy yoki bo'yoqni olib tashlash"
WALL_TILE = "Ish: devordan eski plitkani ko'chirish"
FLOOR_BOARD = "Ish: poldan eski laminat yoki linoleumni olib tashlash"
FLOOR_TILE = "Ish: poldan eski plitkani ko'chirish"
SCREED = "Ish: styajka quyish"
SCREED_MIX = "Styajka aralashmasi"
DEBRIS = "Qurilish chiqindisini olib chiqish"
ALL_LABELS = (WALL_FINISH, WALL_TILE, FLOOR_BOARD, FLOOR_TILE, SCREED, SCREED_MIX, DEBRIS)


@pytest.fixture(autouse=True)
def _no_overrides():
    no.set_overrides({})
    yield
    no.set_overrides({})


def _room(state: dict | None = None, door_on_a: bool = False) -> SimpleNamespace:
    walls = [{"id": w, "length": ln, "elements": []} for w, ln in (("A", 4.0), ("B", 3.0), ("C", 4.0), ("D", 3.0))]
    if door_on_a:
        walls[0]["elements"] = [{"type": "eshik", "width": 0.9, "height": 2.0}]
    return SimpleNamespace(
        id="r1", name="Yotoqxona", room_type="bedroom",
        ceiling_h=2.5, floor_area=12.0, net_wall_area=35.0, perimeter=14.0, openings_count=0,
        geometry={"walls": walls}, surfaces={}, state={"designState": state or {}},
    )


def _lines(room, current_state="tayyor", catalog=None) -> dict:
    est = compute_estimate(room, {}, {}, current_state=current_state, catalog=catalog or {})
    return {ln.label.split(": ")[0] if ln.label.startswith(SCREED_MIX) else ln.label: ln for ln in est.lines}


def test_nothing_chosen_nothing_listed():
    for state in ({}, {"demolition": {}, "screed": None}, {"demolition": {"walls": {}, "floor": None}}):
        lines = _lines(_room(state))
        assert not set(ALL_LABELS) & set(lines), state


def test_wall_tile_strip_by_the_chosen_walls_net_area():
    lines = _lines(_room({"demolition": {"walls": {"A": "tile"}}}, door_on_a=True))
    line = lines[WALL_TILE]
    # 4.0 m × 2.5 m − 0.9 × 2.0 door = 8.2 m²
    assert line.qty == pytest.approx(8.2)
    assert (line.unit, line.unit_price_uzs, line.category) == ("m²", 30_000, "demontaj")
    assert line.formula == "8.20 m² × 30 000 so'm"
    assert WALL_FINISH not in lines
    assert group_key_for(line.category) == "tayyorlash"


def test_a_wall_key_overrides_all():
    lines = _lines(_room({"demolition": {"walls": {"ALL": "paint_wallpaper", "A": "tile"}}}))
    assert lines[WALL_TILE].qty == pytest.approx(10.0)  # A alone: 4 × 2.5
    assert lines[WALL_FINISH].qty == pytest.approx(25.0)  # B, C, D: (3 + 4 + 3) × 2.5, A not twice
    assert lines[WALL_FINISH].unit_price_uzs == 15_000


def test_an_unknown_choice_is_no_choice():
    lines = _lines(_room({"demolition": {"walls": {"A": "nothing", "B": None}, "floor": "marble"}}))
    assert not set(ALL_LABELS) & set(lines)


@pytest.mark.parametrize("floor, label, price", [("board", FLOOR_BOARD, 25_000), ("tile", FLOOR_TILE, 30_000)])
def test_floor_strip_by_floor_area(floor, label, price):
    lines = _lines(_room({"demolition": {"floor": floor}}))
    line = lines[label]
    assert (line.qty, line.unit, line.unit_price_uzs, line.category) == (12.0, "m²", price, "demontaj")
    other = FLOOR_TILE if label == FLOOR_BOARD else FLOOR_BOARD
    assert other not in lines


def test_screed_work_by_floor_area():
    lines = _lines(_room({"screed": {"thicknessMm": 50}}))
    work = lines[SCREED]
    assert (work.qty, work.unit, work.unit_price_uzs, work.category) == (12.0, "m²", 40_000, "styajka")
    assert group_key_for("styajka") == "pol"
    # Screed alone is not demolition: no debris.
    assert DEBRIS not in lines


def test_screed_material_from_the_norm_is_approximate():
    lines = _lines(_room({"screed": {"thicknessMm": 50}}))
    mix = lines[SCREED_MIX]
    kg = 12.0 * N["screed_kg_m2_per_cm"] * 5
    bags = -(-kg // N["screed_bag_kg"])
    assert mix.qty == bags
    assert (mix.unit, mix.unit_price_uzs, mix.category) == ("qop", N["screed_bag_uzs"], "styajka")
    assert mix.is_approximate
    assert mix.label == SCREED_MIX


def test_a_thicker_screed_needs_more_bags():
    thin = _lines(_room({"screed": {"thicknessMm": 30}}))[SCREED_MIX].qty
    thick = _lines(_room({"screed": {"thicknessMm": 100}}))[SCREED_MIX].qty
    assert thick > thin


def test_screed_material_from_the_shop():
    shop = SimpleNamespace(id="m1", name_uz="Pesko-beton M300 40 kg", price_uzs=52_000, unit="qop",
                           store=None, image_url=None, pack_unit="kg", pack_qty=40)
    lines = _lines(_room({"screed": {"thicknessMm": 50}}), catalog={"styajka": shop})
    mix = lines[SCREED_MIX]
    assert mix.unit_price_uzs == 52_000
    assert mix.label == f"{SCREED_MIX}: Pesko-beton M300 40 kg"
    assert not mix.is_approximate


@pytest.mark.parametrize("screed", [None, {}, {"thicknessMm": 0}, {"thicknessMm": "50"}, {"thicknessMm": True}])
def test_an_unreadable_screed_is_no_screed(screed):
    lines = _lines(_room({"screed": screed}))
    assert SCREED not in lines and SCREED_MIX not in lines


def test_debris_only_with_demolition():
    assert DEBRIS not in _lines(_room())
    for demolition in ({"walls": {"B": "paint_wallpaper"}}, {"floor": "tile"}):
        debris = _lines(_room({"demolition": demolition}))[DEBRIS]
        assert (debris.qty, debris.unit, debris.unit_price_uzs, debris.category) == (12.0, "m²", 15_000, "chiqindi")
        assert group_key_for("chiqindi") == "boshqa"


def test_an_admin_override_reprices_demolition():
    no.set_overrides({"extra_works": {"work_strip_wall_tile_m2_uzs": 45_000}})
    line = _lines(_room({"demolition": {"walls": {"A": "tile"}}}))[WALL_TILE]
    assert line.unit_price_uzs == 45_000


@pytest.mark.parametrize("stage", ["xom", "suvoq", "tayyor"])
def test_shown_whatever_the_stage(stage):
    state = {"demolition": {"walls": {"ALL": "tile"}, "floor": "board"}, "screed": {"thicknessMm": 50}}
    lines = _lines(_room(state), current_state=stage)
    assert {WALL_TILE, FLOOR_BOARD, SCREED, SCREED_MIX, DEBRIS} <= set(lines)


def test_each_line_once():
    state = {"demolition": {"walls": {"ALL": "tile", "A": "tile"}, "floor": "board"}, "screed": {"thicknessMm": 50}}
    est = compute_estimate(_room(state), {}, {}, current_state="tayyor", catalog={})
    labels = [ln.label for ln in est.lines]
    for label in (WALL_TILE, FLOOR_BOARD, SCREED, SCREED_MIX, DEBRIS):
        assert labels.count(label) == 1, label
    assert next(ln for ln in est.lines if ln.label == WALL_TILE).qty == pytest.approx(35.0)


@pytest.mark.parametrize("lang", ["ru", "en"])
@pytest.mark.parametrize("label", ALL_LABELS + (f"{SCREED_MIX}: Pesko-beton M300",))
def test_every_new_label_is_translated(label, lang):
    assert localize_label(label, lang) != label
