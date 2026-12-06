"""The electrician's «Ish: ...» lines (2026-12-05): the chase and the laying of the cable by its
metre, fitting the lights by group (a floor lamp is plugged in, not fitted), and the LED strip by
its metre. Prices in bathroom_extras_norms.json → electrics, which the admin can override."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.services import norm_overrides as no
from app.services.smeta import compute_estimate
from app.services.smeta_text import localize_label

E = no.base("bathroom_extras")["electrics"]


@pytest.fixture(autouse=True)
def _no_overrides():
    no.set_overrides({})
    yield
    no.set_overrides({})


def _room(state: dict | None = None, **overrides) -> SimpleNamespace:
    defaults = dict(
        name="Yotoqxona", room_type="bedroom",
        ceiling_h=2.7, floor_area=12.0, net_wall_area=37.8, perimeter=14.0, openings_count=0,
        geometry={"walls": []}, surfaces={}, state=state or {},
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


def _lines(est) -> dict:
    return {ln.label: ln for ln in est.lines}


def _lights(*kinds: str) -> list[dict]:
    return [{"type": k, "x": i} for i, k in enumerate(kinds)]


CHASE = "Ish: shtroba (elektr kabeli)"
LAY = "Ish: kabel yotqizish"
HANG = "Ish: qandil yoki osma chiroq o'rnatish"
CEIL = "Ish: shift chirog'ini o'rnatish"
SPOT = "Ish: spot chiroq o'rnatish"
STRIP = "Ish: LED lenta o'rnatish"
NEW_LABELS = (CHASE, LAY, HANG, CEIL, SPOT, STRIP)


def test_the_new_prices_are_in_the_norm_file():
    assert (E["work_chase_m_uzs"], E["work_cable_m_uzs"]) == (15_000, 5_000)
    assert (E["work_light_hanging_uzs"], E["work_light_ceiling_uzs"], E["work_light_spot_uzs"]) == (100_000, 60_000, 30_000)
    assert E["work_led_strip_m_uzs"] == 15_000


@pytest.mark.parametrize("wiring_meters", [None, 23.4])
def test_cable_metres_bring_the_chase_and_laying_work(wiring_meters):
    state = {"electricals": [{"type": "socket1"}, {"type": "socket2"}, {"type": "switch1"}]}
    lines = _lines(compute_estimate(_room(state), {}, {}, wiring_meters=wiring_meters))
    cable = lines["Elektr kabel"]
    for label, price in ((CHASE, 15_000), (LAY, 5_000)):
        work = lines[label]
        assert (work.category, work.unit, work.unit_price_uzs) == ("elektr", "m", price)
        assert work.qty == pytest.approx(cable.qty)
        assert work.is_approximate == cable.is_approximate
        assert work.subtotal_uzs == round(cable.qty * price)
        assert work.formula.endswith("so'm") and " m × " in work.formula


def test_no_cable_line_no_cable_work():
    lines = _lines(compute_estimate(_room(), {}, {}))
    assert "Elektr kabel" not in lines
    assert CHASE not in lines and LAY not in lines


def test_lights_are_hung_by_group():
    state = {"lights": _lights("chandelier", "chandelier", "pendant", *["spotlight"] * 4)}
    lines = _lines(compute_estimate(_room(state), {}, {}))
    hang, spot = lines[HANG], lines[SPOT]
    assert (hang.qty, hang.unit, hang.unit_price_uzs, hang.category) == (3, "dona", 100_000, "chiroq")
    assert (spot.qty, spot.unit, spot.unit_price_uzs, spot.category) == (4, "dona", 30_000, "chiroq")
    assert CEIL not in lines


def test_ceiling_group_and_unknown_kinds():
    state = {"lights": [*_lights("ceiling", "bra", "led_panel"), {"x": 9}, {"type": "future_kind"}]}
    lines = _lines(compute_estimate(_room(state), {}, {}))
    assert (lines[CEIL].qty, lines[CEIL].unit_price_uzs) == (5, 60_000)


def test_a_floor_lamp_is_not_installed():
    lines = _lines(compute_estimate(_room({"lights": _lights("floor_lamp", "floor_lamp")}), {}, {}))
    assert "Chiroq: Torsher" in lines  # still bought
    assert not [lbl for lbl in lines if lbl in (HANG, CEIL, SPOT)]


def test_led_strip_work_follows_the_strip_metres():
    state = {"designState": {"ceiling": {"design": "border", "settings": {"strip": True}}}}
    lines = _lines(compute_estimate(_room(state), {}, {}))
    strip = next(ln for lbl, ln in lines.items() if lbl.startswith("LED lenta"))
    work = lines[STRIP]
    assert (work.category, work.unit, work.unit_price_uzs) == ("shift", "m", 15_000)
    assert work.qty == pytest.approx(strip.qty)


def test_no_strip_no_strip_work():
    state = {"designState": {"ceiling": {"design": "border", "settings": {"strip": False}}}}
    assert STRIP not in _lines(compute_estimate(_room(state), {}, {}))


def test_light_points_are_not_paid_twice():
    # «Ish: elektr nuqtalarini o'rnatish» counts only the wall devices (sockets, switches); a light's
    # fitting is its own line, so lights never add to the points.
    state = {"electricals": [{"type": "socket1"}, {"type": "switch1"}], "lights": _lights("ceiling", "spotlight")}
    lines = _lines(compute_estimate(_room(state), {}, {}))
    assert lines["Ish: elektr nuqtalarini o'rnatish"].qty == 2
    assert lines[CEIL].qty == 1 and lines[SPOT].qty == 1


def test_an_admin_override_reprices_the_work():
    no.set_overrides({"bathroom_extras": {"electrics.work_chase_m_uzs": 20_000, "electrics.work_light_spot_uzs": 40_000}})
    state = {"electricals": [{"type": "socket1"}], "lights": _lights("spotlight")}
    lines = _lines(compute_estimate(_room(state), {}, {}))
    assert lines[CHASE].unit_price_uzs == 20_000
    assert lines[SPOT].unit_price_uzs == 40_000


@pytest.mark.parametrize("lang", ["ru", "en"])
@pytest.mark.parametrize("label", NEW_LABELS)
def test_every_new_electrical_work_label_is_translated(label, lang):
    assert localize_label(label, lang) != label


def _lamp(rid: str, placement: str, price: int = 900_000, active: bool = True) -> SimpleNamespace:
    return SimpleNamespace(id=rid, name_uz=f"Lamp {rid}", category="lampa", placement=placement, price_uzs=price,
                           is_active=active, store_id=None, store_name=None, glb_url="x.glb")


def test_shop_lamps_placed_as_models_are_bought_once_and_fitted_by_where_they_hang():
    """A catalog lamp (Furniture "lampa", 2026-12-06) is in state.furniture, not state.lights: one «Jihoz»
    line buys it, no «Chiroq» line does, and the electrician fits it as the studio's own of its kind."""
    from app.services.smeta import furniture_catalog_key

    rows = {"c": _lamp("c", "shift"), "b": _lamp("b", "devor"), "f": _lamp("f", "pol"), "x": _lamp("x", "shift", active=False)}
    catalog = {furniture_catalog_key(k): v for k, v in rows.items()}
    state = {"furniture": [
        {"furniture_id": "c", "x": 0, "y": 0, "rotation": 0, "onCeiling": True},
        {"furniture_id": "c", "x": 900, "y": 0, "rotation": 0, "onCeiling": True},
        {"furniture_id": "b", "x": 0, "y": -1000, "rotation": 0, "wallId": "A", "elevationMm": 1500},
        {"furniture_id": "f", "x": 500, "y": 500, "rotation": 0},
        {"furniture_id": "x", "x": 0, "y": 500, "rotation": 0, "onCeiling": True},
    ]}
    lines = _lines(compute_estimate(_room(state), {}, {}, catalog=catalog))
    assert lines["Jihoz: Lamp c"].qty == 2 and lines["Jihoz: Lamp c"].subtotal_uzs == 1_800_000
    assert not any(label.startswith("Chiroq:") for label in lines)
    assert (lines[HANG].qty, lines[HANG].unit_price_uzs) == (2, E["work_light_hanging_uzs"])
    assert (lines[CEIL].qty, lines[CEIL].unit_price_uzs) == (1, E["work_light_ceiling_uzs"])


def test_shop_lamps_add_to_the_studio_lights_own_groups():
    from app.services.smeta import furniture_catalog_key

    catalog = {furniture_catalog_key("c"): _lamp("c", "shift")}
    state = {"lights": _lights("chandelier"), "furniture": [{"furniture_id": "c", "x": 0, "y": 0, "rotation": 0, "onCeiling": True}]}
    lines = _lines(compute_estimate(_room(state), {}, {}, catalog=catalog))
    assert lines[HANG].qty == 2
