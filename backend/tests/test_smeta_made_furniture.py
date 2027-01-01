"""Furniture built in /mebel and placed in a room, in the estimate: one line per piece, named and
priced from its current row, whatever the placed copy still says and whatever the piece is called."""
from __future__ import annotations

import copy
import uuid
from types import SimpleNamespace

import pytest

from app.services import estimate_catalog as ec
from app.services.delta import compute_delta
from app.services.made_furniture import MadePiece
from app.services.smeta import compute_estimate, furniture_catalog_key, made_catalog_key, split_made_furniture
from app.services.smeta_text import localize_label, localize_warning

FLOOR, WALL, SHOP = (str(uuid.uuid4()) for _ in range(3))
PARTIAL = "Narx to'liq emas: mebel loyihasida ba'zi narxlar kiritilmagan."
MISSING = "Narx kiritilmagan: mebel loyihasida narxlarni kiriting."


def _wall(wall_id: str, length: float) -> dict:
    return {"id": wall_id, "length": length, "height": 2.7, "elements": []}


def _room(*furniture: dict, **overrides) -> SimpleNamespace:
    """A kitchen with a painted wall, so that there is an estimate around the furniture."""
    values = dict(
        name="Oshxona", room_type="oshxona", ceiling_h=2.7, floor_area=12.0, net_wall_area=37.8, perimeter=14.0,
        openings_count=0, geometry={"walls": [_wall("A", 4.0), _wall("B", 3.0), _wall("C", 4.0), _wall("D", 3.0)]},
        surfaces={}, furniture_layout=[], room_scan=None,
        state={"furniture": list(furniture), "designState": {"wallCoverings": {"ALL": {"kind": "paint", "color": "#fff"}}}},
    )
    values.update(overrides)
    return SimpleNamespace(**values)


def _placed(furniture_id=FLOOR, name="Eski nom", price=1_000_000, **kw) -> dict:
    return {"id": f"p{uuid.uuid4().hex[:6]}", "furniture_id": furniture_id, "name": name, "unitPriceUzs": price,
            "x": 100, "y": 100, "rotation": 0, **kw}


def _made(furniture_id=FLOOR, name="Oshxona", price=7_300_000, *, incomplete=False, empty=False) -> dict:
    return {made_catalog_key(furniture_id): MadePiece(
        name=name, price_uzs=price, price_incomplete=incomplete, is_empty=empty)}


def _estimate(room, catalog):
    return compute_estimate(room, {}, {}, catalog=catalog)


def _jihoz(estimate):
    return [ln for ln in estimate.lines if ln.category == "jihoz"]


def test_the_line_is_named_and_priced_from_the_row_not_from_the_placed_copy():
    [line] = _jihoz(_estimate(_room(_placed()), _made()))
    assert (line.label, line.unit_price_uzs, line.subtotal_uzs) == ("Jihoz: Oshxona", 7_300_000, 7_300_000)
    assert (line.qty, line.unit, line.formula) == (1, "dona", "1 dona × 7 300 000 so'm")
    assert line.is_approximate is False and line.warning is None and line.needs_ai_price is False


def test_the_two_halves_add_up_to_the_projects_price():
    catalog = {**_made(FLOOR, "Oshxona · pastki qator", 5_100_001), **_made(WALL, "Oshxona · tepa qator", 2_199_999)}
    lines = _jihoz(_estimate(_room(_placed(FLOOR), _placed(WALL)), catalog))
    assert {ln.label: ln.subtotal_uzs for ln in lines} == {
        "Jihoz: Oshxona · pastki qator": 5_100_001, "Jihoz: Oshxona · tepa qator": 2_199_999}
    assert sum(ln.subtotal_uzs for ln in lines) == 7_300_000


@pytest.mark.parametrize("name", ["Moyka osti", "Shkaf", "Oshxona garnituri", "Rakovina ostidagi tumba", "Dush"])
def test_the_name_makes_it_no_fixture_and_brings_no_work(name):
    """A piece called "Moyka osti" (under the sink) is no sink, and a wardrobe's assembly is in its price."""
    room = _room(_placed(name=name))
    estimate = _estimate(room, _made(name=name))
    [line] = [ln for ln in estimate.lines if ln.label == f"Jihoz: {name}"]
    without = _estimate(_room(), {})
    assert [ln for ln in estimate.lines if ln is not line] == without.lines
    assert estimate.total_uzs == without.total_uzs + 7_300_000
    assert not [ln for ln in estimate.lines if "yig'ish" in ln.label]


def test_a_partial_price_says_so():
    [line] = _jihoz(_estimate(_room(_placed()), _made(price=900_000, incomplete=True)))
    assert (line.unit_price_uzs, line.is_approximate, line.warning) == (900_000, True, PARTIAL)


@pytest.mark.parametrize("price", [None, 0])
def test_a_piece_without_a_price_costs_nothing_and_says_so(price):
    """No price is ever made up for it: not the 2 000 000 of an unknown piece, not an AI's."""
    [line] = _jihoz(_estimate(_room(_placed()), _made(price=price, incomplete=True)))
    assert (line.unit_price_uzs, line.subtotal_uzs) == (0, 0)
    assert (line.is_approximate, line.warning, line.needs_ai_price) == (True, MISSING, False)


def test_an_empty_piece_is_not_in_the_estimate():
    estimate = _estimate(_room(_placed()), _made(empty=True))
    assert estimate.lines == _estimate(_room(), {}).lines


def test_the_same_piece_placed_twice_is_one_line_of_two():
    [line] = _jihoz(_estimate(_room(_placed(), _placed()), _made()))
    assert (line.qty, line.subtotal_uzs) == (2, 14_600_000)


def test_a_shop_piece_beside_it_is_priced_as_before():
    shop = SimpleNamespace(id=uuid.UUID(SHOP), name_uz="Divan Milano", price_uzs=4_200_000, is_active=True,
                           store=SimpleNamespace(id=uuid.uuid4(), name="Mebel Plaza"))
    catalog = {furniture_catalog_key(SHOP): shop}
    own_upload = _placed("abc123", "Mening stulim", 1_500_000)
    alone = _estimate(_room(_placed(SHOP), own_upload), catalog)
    both = _estimate(_room(_placed(SHOP), _placed(), own_upload), {**catalog, **_made()})
    assert [ln for ln in both.lines if ln.label != "Jihoz: Oshxona"] == alone.lines
    assert {ln.store_name for ln in _jihoz(both) if ln.label == "Jihoz: Divan Milano"} == {"Mebel Plaza"}


def test_a_piece_whose_row_is_not_the_owners_keeps_the_placed_copy():
    """Review focus 4: nothing is loaded for it, so only what the room itself says is used."""
    [line] = [ln for ln in _jihoz(_estimate(_room(_placed()), {})) if ln.unit == "dona" and "Ish:" not in ln.label]
    assert (line.label, line.unit_price_uzs) == ("Jihoz: Eski nom", 1_000_000)


def test_the_room_is_left_as_it_was():
    room = _room(_placed(), _placed("couch_84", "Divan", None))
    state, before = room.state, copy.deepcopy(room.state)
    _estimate(room, _made())
    assert room.state is state and room.state == before

    seen, lines = split_made_furniture(room, _made())
    assert len(lines) == 1 and [item["furniture_id"] for item in seen.state["furniture"]] == ["couch_84"]
    assert (seen.floor_area, seen.geometry) == (room.floor_area, room.geometry)
    with pytest.raises(AttributeError):
        seen.state = {}
    with pytest.raises(AttributeError):
        seen.no_such_field


@pytest.mark.parametrize("state", [None, {}, {"furniture": None}, {"furniture": [None, {}, {"furniture_id": 7}]}])
def test_a_room_without_a_made_piece_is_used_itself(state):
    room = _room(state=state)
    assert split_made_furniture(room, _made()) == (room, [])
    assert split_made_furniture(room, None)[0] is room


def test_the_comparison_with_a_raw_room_lists_it_once():
    stage = SimpleNamespace(current_state="suvoq", floor_state=None, ceiling_state=None)
    delta = compute_delta(_room(_placed()), stage, {}, {}, None, _made())
    for estimate in (delta.full_estimate, delta.delta_estimate):
        assert [ln.subtotal_uzs for ln in _jihoz(estimate)] == [7_300_000]


@pytest.mark.parametrize("warning, ru, en", [
    (PARTIAL, "Цена неполная: в проекте мебели указаны не все цены.",
     "The price is not complete: some prices are missing in the furniture project."),
    (MISSING, "Цена не указана: укажите цены в проекте мебели.",
     "No price yet: enter the prices in the furniture project."),
])
def test_the_warnings_are_translated(warning, ru, en):
    assert (localize_warning(warning, "ru"), localize_warning(warning, "en")) == (ru, en)
    assert localize_label("Jihoz: Moyka osti", "en").endswith(": Moyka osti")  # the user's own name stays


# --- loading the rows ----------------------------------------------------------------------------

class _Session:
    def __init__(self, rows=(), fail=False):
        self.rows, self.fail, self.statements = rows, fail, []

    async def execute(self, statement):
        self.statements.append(statement)
        if self.fail:
            raise RuntimeError("db down")
        return SimpleNamespace(all=lambda: list(self.rows), scalars=lambda: SimpleNamespace(all=lambda: []))


class TestLoad:
    async def test_one_question_about_the_owners_made_pieces(self):
        row = SimpleNamespace(id=uuid.UUID(FLOOR), name="Oshxona", price_uzs=5, price_incomplete=True, is_empty=False)
        db = _Session([row])
        room = _room(_placed(), _placed(), _placed("couch_84"), apartment_id=uuid.uuid4())
        assert await ec.load_made_furniture(db, room) == _made(price=5, incomplete=True)
        [asked] = db.statements
        sql, params = str(asked), asked.compile().params
        assert "user_models.mebel_part IS NOT NULL" in sql
        assert "apartments.user_id = user_models.user_id" in sql
        assert room.apartment_id in params.values() and [uuid.UUID(FLOOR)] in params.values()

    @pytest.mark.parametrize("furniture", [[], [_placed("couch_84"), _placed("abc123")]])
    async def test_no_uuid_no_question(self, furniture):
        db = _Session()
        assert await ec.load_made_furniture(db, _room(*furniture, apartment_id=uuid.uuid4())) == {}
        assert db.statements == []

    async def test_a_failed_question_leaves_the_estimate_standing(self):
        assert await ec.load_made_furniture(_Session(fail=True), _room(_placed(), apartment_id=uuid.uuid4())) == {}

    @pytest.mark.parametrize("shop_products_fail", [False, True])
    async def test_the_estimates_catalog_carries_them_on_both_paths(self, monkeypatch, shop_products_fail):
        async def made(db, room):
            return _made()

        async def no_shop_furniture(db, room):
            return {}

        monkeypatch.setattr(ec, "load_made_furniture", made)
        monkeypatch.setattr(ec, "load_furniture_catalog", no_shop_furniture)
        assert await ec.load_estimate_catalog(_Session(fail=shop_products_fail), _room(_placed())) == _made()
