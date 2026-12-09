"""Owned scan items in the estimate (spec 2026-12-09): never bought, removal and move-out work only."""
from __future__ import annotations

from types import SimpleNamespace

from app.services import norm_catalog
from app.services.smeta import _furniture_lines, _plumbing_lines, compute_estimate

GEOMETRY = {"walls": [
    {"id": "A", "length": 2.5, "elements": []}, {"id": "B", "length": 2.0, "elements": []},
    {"id": "C", "length": 2.5, "elements": []},
    {"id": "D", "length": 2.0, "elements": [{"type": "eshik", "width": 0.7, "position": 0.5}]},
]}
OLD_FIXTURES = "Ish: eski santexnikani demontaj qilish"
OLD_PIPES = "Ish: eski quvurlarni demontaj qilish"
REMOVE_TOILET = "Ish: eski unitazni olib chiqib tashlash"
MOVE = "Ish: mebelni chiqarish va qaytarish"


def sofa(i="s1", **extra):
    return {"id": i, "furniture_id": f"slug-{i}", "name": "Divan", "x": 0, "y": 0, "rotation": 0,
            "unitPriceUzs": 3_000_000, **extra}


def toilet(i="t1", **extra):
    return {"id": i, "furniture_id": f"slug-{i}", "name": "Unitaz kompakt", "x": 0, "y": 0, "rotation": 0,
            "unitPriceUzs": 1_000_000, **extra}


def room(furniture=(), washers=None, design=None, plumbing=None, room_type="hammom", scan=None, **kw):
    state: dict = {"furniture": list(furniture)}
    if plumbing is not None:
        state["plumbing"] = list(plumbing)
    if washers is not None:
        state["washers"] = washers
    if design is not None:
        state["designState"] = design
    return SimpleNamespace(
        state=state, geometry=GEOMETRY, room_type=room_type, name="Hammom", room_scan=scan,
        net_wall_area=23.2, floor_area=4.5, perimeter=8.6, openings_count=0, ceiling_h=2.7,
        surfaces=kw.get("surfaces", {}), furniture_layout=[],
    )


def estimate(r):
    return compute_estimate(r, {}, {}, catalog={}).lines


def labelled(lines, label):
    return [ln for ln in lines if ln.label == label]


def total(lines, category):
    return sum(ln.total_uzs for ln in lines if ln.category == category)


def test_an_owned_sofa_that_stays_adds_no_purchase():
    assert total(estimate(room([sofa(owned=True)])), "jihoz") == 0
    assert _furniture_lines(room([sofa(owned=True)])) == []


def test_an_owned_toilet_that_stays_adds_no_lines_at_all():
    r = room([toilet(owned=True)])
    assert _plumbing_lines(r, {}) == []
    assert not [ln for ln in estimate(r) if ln.category == "santexnika"]


def test_saved_points_of_an_owned_toilet_are_not_priced():
    points = [
        {"id": "t1:drain", "kind": "drain", "diameterMm": 110, "wallId": "B", "positionMm": 600, "heightMm": 200, "fixtureId": "t1"},
        {"id": "t1:cold", "kind": "cold", "diameterMm": 20, "wallId": "B", "positionMm": 800, "heightMm": 150, "fixtureId": "t1"},
    ]
    assert _plumbing_lines(room([toilet(owned=True)], plumbing=points), {}) == []


def test_an_owned_washer_that_stays_adds_nothing():
    r = room(washers=[{"id": "m1", "wallId": "A", "positionMm": 800, "owned": True}], plumbing=[])
    assert _plumbing_lines(r, {}) == []


def test_replaced_sofa_prices_the_new_one_and_one_removal():
    r = room([sofa("old", owned=True, replacedBy="new"), sofa("new")], room_type="mehmonxona")
    lines = estimate(r)
    assert [ln.qty for ln in labelled(lines, "Jihoz: Divan")] == [1]
    rem = labelled(lines, "Ish: olib chiqib tashlash — Divan")
    assert [(ln.qty, ln.unit_price_uzs, ln.category) for ln in rem] == [(1, 100_000, "demontaj")]


def test_removed_sofa_prices_only_the_removal():
    lines = estimate(room([sofa(owned=True, removed=True)], room_type="mehmonxona"))
    assert total(lines, "jihoz") == 0
    assert [ln.unit_price_uzs for ln in labelled(lines, "Ish: olib chiqib tashlash — Divan")] == [100_000]


def test_replaced_toilet_prices_new_fixture_as_today_plus_fixture_demolition():
    from app.services.plumbing import load_plumbing_norms

    base = _plumbing_lines(room([toilet("new")], plumbing=[]), {})
    r = room([toilet("old", owned=True, replacedBy="new"), toilet("new")], plumbing=[])
    got = _plumbing_lines(r, {})
    extra = [ln for ln in got if ln.label == REMOVE_TOILET]
    assert [(ln.qty, ln.unit_price_uzs, ln.category) for ln in extra] == [
        (1, int(load_plumbing_norms()["work_demolition_fixture_uzs"]["toilet"]), "santexnika")]
    assert [(ln.label, ln.qty, ln.unit_price_uzs) for ln in got if ln is not extra[0]] == [
        (ln.label, ln.qty, ln.unit_price_uzs) for ln in base]
    assert any(ln.label == "Ish: unitaz o'rnatish" for ln in got)
    assert not [ln for ln in estimate(r) if ln.label.startswith("Ish: olib chiqib tashlash")]


def test_removed_kitchen_sink_uses_the_sink_demolition_norm():
    from app.services.plumbing import load_plumbing_norms

    r = room(washers=[{"id": "k1", "kind": "kitchen_sink", "wallId": "A", "positionMm": 800, "owned": True, "removed": True}],
             plumbing=[], room_type="oshxona")
    got = _plumbing_lines(r, {})
    assert [(ln.label, ln.unit_price_uzs) for ln in got] == [
        ("Ish: eski moykani olib chiqib tashlash", int(load_plumbing_norms()["work_demolition_fixture_uzs"]["sink"]))]


REVIEWED = {"review_done": True}


def test_checkbox_in_a_reviewed_room_prices_only_old_pipes():
    r = room([toilet("new")], design={"plumbingDemolition": True}, plumbing=[], scan=REVIEWED)
    labels = [ln.label for ln in _plumbing_lines(r, {})]
    assert OLD_FIXTURES not in labels and OLD_PIPES in labels


def test_checkbox_and_owned_removal_never_double_count():
    r = room([toilet("old", owned=True, replacedBy="new"), toilet("new")],
             design={"plumbingDemolition": True}, plumbing=[], scan=REVIEWED)
    got = _plumbing_lines(r, {})
    assert [ln.label for ln in got if "toilet" in ln.label.lower() or "unitaz" in ln.label].count(REMOVE_TOILET) == 1
    assert OLD_FIXTURES not in [ln.label for ln in got]


def test_unreviewed_room_keeps_todays_checkbox_lines():
    r = room([toilet("new")], design={"plumbingDemolition": True}, plumbing=[])
    labels = [ln.label for ln in _plumbing_lines(r, {})]
    assert OLD_FIXTURES in labels and OLD_PIPES in labels


def stay_room(design=None, floor_area=4.5, **kw):
    return room([sofa(owned=True)], design=design, room_type="mehmonxona", **kw)


def test_move_out_fires_only_on_an_explicit_pick():
    assert not labelled(estimate(stay_room()), MOVE)
    assert not labelled(estimate(stay_room({"wallCoverings": {"ALL": {"kind": "plaster"}}})), MOVE)
    assert not labelled(estimate(stay_room({"floorType": "laminate"})), MOVE)
    painted = estimate(stay_room({"wallCoverings": {"A": {"kind": "paint", "color": "#fff"}}}))
    assert [(ln.qty, ln.unit_price_uzs, ln.category) for ln in labelled(painted, MOVE)] == [(1, 50_000, "demontaj")]
    assert labelled(estimate(stay_room({"demolition": {"floor": "tile"}})), MOVE)
    assert labelled(estimate(stay_room({"floorConfigured": True, "floorType": "laminate"})), MOVE)


def test_move_out_is_one_line_per_room():
    bed = {"id": "b1", "furniture_id": "slug-b1", "name": "Krovat", "x": 0, "y": 0, "rotation": 0, "owned": True}
    r = room([sofa("s1", owned=True), sofa("s2", owned=True), bed],
             design={"wallCoverings": {"A": {"kind": "paint", "color": "#fff"}}}, room_type="mehmonxona")
    assert [ln.qty for ln in labelled(estimate(r), MOVE)] == [3]


def test_new_norms_are_named_for_the_admin():
    for key in ("work_remove_item_uzs", "work_move_furniture_uzs"):
        assert key in norm_catalog.CATALOG["extra_works"]


# ─── Review fixes ─────────────────────────────────────────────────────────────

def tub(i="v1", **extra):
    return {"id": i, "furniture_id": f"slug-{i}", "name": "Vanna 1", "x": 100, "y": 100, "rotation": 0, **extra}


def wet(r):
    from app.services.smeta import _fixed_footprint_m2, _waterproofing_lines, _wet_fixtures

    return (_wet_fixtures(r, {}), _fixed_footprint_m2(r, {}, {}),
            [(ln.label, ln.qty) for ln in _waterproofing_lines(r, {})])


def test_a_removed_owned_bathtub_changes_neither_waterproofing_nor_footprint():
    assert wet(room([tub(owned=True, removed=True)])) == wet(room([]))


def test_a_replaced_owned_bathtub_counts_only_the_new_one():
    assert wet(room([tub("old", owned=True, replacedBy="new"), tub("new")])) == wet(room([tub("new")]))


def test_a_staying_owned_bathtub_still_counts():
    assert wet(room([tub(owned=True)])) == wet(room([tub()]))
    assert wet(room([tub(owned=True)]))[1] > 0


def test_an_unspecified_ceiling_design_is_not_a_pick():
    plaster = {"wallCoverings": {"ALL": {"kind": "plaster"}}}
    assert not labelled(estimate(stay_room({**plaster, "ceiling": {"design": "non_drop"}})), MOVE)
    assert labelled(estimate(stay_room({**plaster, "ceiling": {"design": "stretch"}})), MOVE)


def test_replaced_owned_toilet_is_not_priced_twice_without_review_done():
    r = room([toilet("old", owned=True, replacedBy="new"), toilet("new")],
             design={"plumbingDemolition": True}, plumbing=[], scan={"review_done": False})
    got = [ln.label for ln in _plumbing_lines(r, {})]
    assert got.count(REMOVE_TOILET) == 1 and OLD_FIXTURES not in got and OLD_PIPES in got


def test_a_removed_owned_washing_machine_prices_its_carrying_out():
    r = room(washers=[{"id": "m1", "wallId": "A", "positionMm": 800, "owned": True, "removed": True}], plumbing=[])
    got = labelled(estimate(r), "Ish: olib chiqib tashlash — Kir yuvish mashinasi")
    assert [(ln.qty, ln.unit_price_uzs, ln.category) for ln in got] == [(1, 100_000, "demontaj")]


def test_an_owned_washer_that_stays_adds_no_santexnika_to_the_estimate():
    r = room(washers=[{"id": "m1", "wallId": "A", "positionMm": 800, "owned": True}], plumbing=[])
    assert not [ln for ln in estimate(r) if ln.category == "santexnika"]
