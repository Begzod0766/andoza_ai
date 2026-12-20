"""AI design within the user's furniture budget (tahlil 15): the chosen pieces never cost more than the
budget together, a piece with no price is never counted as free, and the model is never really called
(every call here is a mock: paid calls 0)."""
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.services import ai_designer as ad
from app.services import llm

WALLS = ["A", "B", "C", "D"]


def _item(label, id_, name, category, price):
    return label, {"id": id_, "name": name, "category": category, "styles": [], "colors": [], "price_uzs": price}


BY_LABEL = dict([
    _item("F1", "sofa", "Divan", "divan", 6_000_000),
    _item("F2", "table", "Jurnal stoli", "stol", 1_500_000),
    _item("F3", "arm", "Kreslo", "kreslo", 2_500_000),
    _item("F4", "shelf", "Javon", "javon", None),
    _item("F5", "rug", "Gilam", "gilam", 800_000),
])
PICKS = {"furniture": [{"id": label} for label in ("F1", "F2", "F3", "F4", "F5")]}


@pytest.fixture(autouse=True)
def _no_real_model():
    """Any real model call here is a failure: the budget is checked with mocks only."""
    async def refuse(*_a, **_k):
        raise AssertionError("a real (paid) AI call was made")
    with patch.object(llm, "call_llm", new=refuse), patch.object(ad, "call_llm", new=refuse):
        yield


def _total(plan):
    prices = {i["id"]: i["price_uzs"] for i in BY_LABEL.values()}
    return sum(prices[f["id"]] for f in plan.furniture)


@pytest.mark.parametrize(
    ("prompt", "budget"),
    [
        ("zamonaviy mehmonxona, byudjet 15 mln", 15_000_000),
        ("mebelga 10 000 000 so'mgacha", 10_000_000),
        ("skandinav, 8 million so'mlik", 8_000_000),
        ("1,5 mln so'm atrofida", 1_500_000),
        ("budjet: 12000000", 12_000_000),
        ("бюджет 9 млн сум", 9_000_000),
        ("500 ming so'm", 500_000),
        ("4 x 3 m xona, 2 ta kreslo, oq devor", None),
        ("12 m2 yotoqxona", None),
        ("", None),
    ],
)
def test_budget_in_prompt(prompt, budget):
    assert ad.budget_in_prompt(prompt) == budget


def test_without_a_budget_nothing_is_dropped_for_price():
    plan = ad.validate_plan(PICKS, BY_LABEL, WALLS)
    assert [f["id"] for f in plan.furniture] == ["sofa", "table", "arm", "shelf", "rug"]
    assert plan.budget_uzs is None and plan.furniture_total_uzs is None


def test_the_chosen_pieces_stay_within_the_budget():
    plan = ad.validate_plan(PICKS, BY_LABEL, WALLS, budget_uzs=9_000_000)
    # The sofa first (6 mln), the table (7.5 mln); the armchair would make 10 mln, so it goes; the rug fits.
    assert [f["id"] for f in plan.furniture] == ["sofa", "table", "rug"]
    assert _total(plan) == plan.furniture_total_uzs == 8_300_000 <= 9_000_000
    assert plan.budget_uzs == 9_000_000
    assert any("Byudjetdan oshgani uchun 1 ta" in w for w in plan.warnings)


def test_a_piece_with_no_price_is_never_counted_as_free():
    plan = ad.validate_plan(PICKS, BY_LABEL, WALLS, budget_uzs=100_000_000)
    assert "shelf" not in [f["id"] for f in plan.furniture]
    assert any("Narxi noma'lum 1 ta" in w for w in plan.warnings)


def test_a_very_small_budget_leaves_only_what_it_pays_for():
    plan = ad.validate_plan({**PICKS, "walls": {"main": {"type": "paint", "color": "#ffffff"}}}, BY_LABEL, WALLS, budget_uzs=1_000_000)
    assert [f["id"] for f in plan.furniture] == ["rug"]
    assert plan.furniture_total_uzs == 800_000


@pytest.mark.parametrize("budget", [500_000, 2_000_000, 7_000_000, 9_900_000, 30_000_000])
def test_never_over_budget(budget):
    plan = ad.validate_plan({**PICKS, "walls": {"main": {"type": "paint", "color": "#ffffff"}}}, BY_LABEL, WALLS, budget_uzs=budget)
    assert _total(plan) <= budget


ROOM = {"name": "Mehmonxona", "room_type": "mehmonxona", "width": 4.0, "depth": 4.0, "ceiling_h": 2.8, "area": 16.0,
        "walls": [{"id": w, "length": 4.0, "openings": []} for w in WALLS]}
FURNITURE = [
    {"id": "sofa", "name_uz": "Divan", "category": "divan", "styles": [], "colors": [], "placement": "pol",
     "footprint_w": 220, "footprint_d": 90, "price_uzs": 6_000_000},
    {"id": "arm", "name_uz": "Kreslo", "category": "kreslo", "styles": [], "colors": [], "placement": "pol",
     "footprint_w": 80, "footprint_d": 80, "price_uzs": 5_000_000},
    {"id": "shelf", "name_uz": "Javon", "category": "javon", "styles": [], "colors": [], "placement": "pol",
     "footprint_w": 100, "footprint_d": 40, "price_uzs": None},
]


def _mock_reply(furniture_ids):
    reply = {"title": "t", "walls": {"main": {"type": "paint", "color": "#ffffff"}}, "lights": [],
             "furniture": furniture_ids, "summary": "Oq devorlar."}
    return AsyncMock(return_value=SimpleNamespace(content=[SimpleNamespace(type="text", text=json.dumps(reply))]))


async def _design(prompt, budget_uzs=None):
    # The menu labels follow the catalog's order after ranking: ask for every label it offers.
    _, by_label = ad.furniture_menu(FURNITURE, "mehmonxona", prompt)
    call = _mock_reply([{"id": label} for label in by_label])
    with patch("app.services.ai_designer.call_llm", new=call):
        plan = await ad.design_room(prompt, ROOM, FURNITURE, user_id="u", budget_uzs=budget_uzs)
    return plan, call


async def test_design_room_tells_the_model_the_budget_and_the_prices_and_holds_to_it():
    plan, call = await _design("zamonaviy mehmonxona, byudjet 10 mln")
    assert call.await_count == 1  # the mock, once; no real call
    message = call.await_args.kwargs["messages"][0]["content"]
    assert "Byudjet: tanlangan mebel jami narxi 10 000 000 so'mdan oshmasin" in message
    assert "narxi 6 000 ming so'm" in message and "narxi noma'lum" in message
    prices = {f["id"]: f["price_uzs"] for f in FURNITURE}
    assert sum(prices[f["id"]] for f in plan.furniture) <= 10_000_000
    assert all(prices[f["id"]] for f in plan.furniture)
    assert plan.budget_uzs == 10_000_000


async def test_design_room_explicit_budget_wins_over_the_words():
    plan, _ = await _design("byudjet 100 mln", budget_uzs=5_500_000)
    assert plan.budget_uzs == 5_500_000
    assert plan.furniture == [f for f in plan.furniture if f["id"] == "arm"]


async def test_design_room_without_a_budget_shows_no_prices():
    plan, call = await _design("zamonaviy mehmonxona")
    message = call.await_args.kwargs["messages"][0]["content"]
    assert "Byudjet:" not in message and "narxi noma'lum" not in message
    assert plan.budget_uzs is None
