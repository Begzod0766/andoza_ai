"""The AI designer leaves a room's own («Sizniki») pieces alone (spec 2026-12-09)."""
from app.services.ai_designer import build_user_message, owned_roles, validate_plan

SOFA = {"id": "f1", "name": "Divan Roma", "category": "divan"}
BY_LABEL = {"A1": SOFA, "A2": {"id": "f2", "name": "Karavot Lux", "category": "karavot"}}
ROOM = {"name": "Mehmonxona", "width": 4.0, "depth": 3.0, "ceiling_h": 2.7, "walls": [{"id": "A", "length": 4.0, "openings": []}]}


def _plan(fixed):
    data = {"furniture": [{"id": "A1"}, {"id": "A2"}]}
    return validate_plan(data, BY_LABEL, ["A"], fixed_roles=fixed)


def test_no_second_sofa_when_an_owned_sofa_stays():
    plan = _plan(frozenset({"sofa"}))
    assert [f["role"] for f in plan.furniture] == ["bed"]
    assert "Xonada sizning o'z mebelingiz bor — ikkinchisi qo'shilmadi" in plan.warnings


def test_no_fixed_roles_keeps_both():
    assert [f["role"] for f in _plan(frozenset()).furniture] == ["sofa", "bed"]


def test_owned_removed_sofa_does_not_block_a_new_one():
    state = [
        {"owned": True, "removed": True, "furniture_id": "f1", "name": "Divan"},
        {"owned": True, "replacedBy": "x", "furniture_id": "f1", "name": "Divan"},
    ]
    assert "sofa" not in owned_roles(state, {"f1": {"category": "divan", "name_uz": "Divan"}})


def test_owned_staying_sofa_blocks_by_catalog_or_entry_name():
    items = {"f1": {"category": "divan", "name_uz": "Divan Roma"}}
    assert "sofa" in owned_roles([{"owned": True, "furniture_id": "f1"}], items)
    assert "bed" in owned_roles([{"owned": True, "name": "Karavot", "category": "karavot"}], {})
    assert owned_roles([{"furniture_id": "f1"}, "junk"], items) == frozenset()


def test_prompt_tells_the_model_about_owned_pieces():
    text = build_user_message("zamonaviy", {**ROOM, "owned_roles": ["sofa"]}, "", [])
    assert "Sizniki" in text and "sofa" in text
    assert "Sizniki" not in build_user_message("zamonaviy", ROOM, "", [])
