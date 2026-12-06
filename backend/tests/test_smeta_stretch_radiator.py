"""Part D (2026-12-06): a stretch ceiling and the room's radiators in the estimate. Priced from
finish_work_norms.json ("stretch_ceiling", "radiator"), which the admin can override."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.services import norm_overrides as no
from app.services.norm_catalog import CATALOG
from app.services.smeta import compute_estimate
from app.services.smeta_text import localize_label

N = no.base("finish_work")


@pytest.fixture(autouse=True)
def _no_overrides():
    no.set_overrides({})
    yield
    no.set_overrides({})


def _room(design_state: dict | None = None, lights: list | None = None, **overrides) -> SimpleNamespace:
    defaults = dict(
        id="r1", name="Yotoqxona", room_type="bedroom",
        ceiling_h=2.7, floor_area=12.0, net_wall_area=37.8, perimeter=14.0, openings_count=0,
        geometry={"walls": [{"id": w, "length": ln, "elements": []} for w, ln in (("A", 4.0), ("B", 3.0), ("C", 4.0), ("D", 3.0))]},
        surfaces={}, state={"designState": design_state or {}, "lights": lights or []},
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


def _stretch(finish: str | None = None) -> dict:
    return {"ceiling": {"design": "stretch", "settings": {"finish": finish} if finish else {}}}


def _lines(room, ceiling_state: str | None = "xom") -> dict:
    est = compute_estimate(room, {}, {}, current_state="tayyor", ceiling_state=ceiling_state)
    return {ln.label: ln for ln in est.lines}


# --- stretch ceiling ---------------------------------------------------------------------------

def test_stretch_ceiling_prices_film_and_fitting_over_the_ceiling_area():
    lines = _lines(_room(_stretch()))
    film = lines["Natyajnoy shift (mat)"]
    assert (film.qty, film.unit, film.unit_price_uzs, film.category) == (12.0, "m²", 30_000, "shift")
    assert film.is_approximate
    work = lines["Ish: natyajnoy shift o'rnatish"]
    assert (work.qty, work.unit, work.unit_price_uzs, work.category) == (12.0, "m²", 25_000, "shift")
    # Turnkey matte 55 000 so'm/m², inside the 50-80 thousand the market quotes.
    assert 50_000 <= N["stretch_ceiling"]["matte_m2_uzs"] + N["stretch_ceiling"]["work_m2_uzs"] <= 80_000
    assert 50_000 <= N["stretch_ceiling"]["glossy_m2_uzs"] + N["stretch_ceiling"]["work_m2_uzs"] <= 80_000


def test_glossy_film_costs_more():
    lines = _lines(_room(_stretch("glossy")))
    assert "Natyajnoy shift (mat)" not in lines
    assert lines["Natyajnoy shift (yaltiroq)"].unit_price_uzs == 40_000


def test_stretch_ceiling_is_not_painted_primed_or_boarded():
    """The same ceiling is never priced twice: no primer, paint, painter or drywall under the film."""
    stretch = _lines(_room(_stretch()))
    painted = _lines(_room({}))
    assert "Ish: shiftni bo'yash" in painted  # a bare slab is painted...
    for label in stretch:  # ...a stretch one is not
        assert "bo'yo" not in label and "grunt" not in label.lower() and "bo'yash" not in label
        assert "gipsokarton" not in label.lower() and "profil" not in label.lower()
    shift_m2 = sum(ln.qty for ln in stretch.values() if ln.category in ("shift", "shift_boyoq") and ln.unit == "m²")
    assert shift_m2 == 24.0  # the film and its fitting, 12 m² each, nothing else


def test_a_finished_ceiling_prices_no_stretch():
    lines = _lines(_room(_stretch()), ceiling_state="tayyor")
    assert not any("atyajnoy" in label for label in lines)


def test_each_ceiling_light_is_a_ring_in_the_film():
    lights = [
        {"id": "1", "type": "spotlight"}, {"id": "2", "type": "spotlight"}, {"id": "3", "type": "chandelier"},
        {"id": "4", "type": "floor_lamp"}, {"id": "5", "type": "bra", "wallId": "A"}, {"id": "6"},
    ]
    lines = _lines(_room(_stretch(), lights=lights))
    hole = lines["Ish: natyajnoy shiftga chiroq teshigi"]
    assert (hole.qty, hole.unit, hole.unit_price_uzs) == (4.0, "dona", 30_000)
    # The lights' own fitting stays the electrician's, unchanged.
    assert lines["Ish: spot chiroq o'rnatish"].qty == 2
    assert "Ish: natyajnoy shiftga chiroq teshigi" not in _lines(_room(_stretch()))
    assert "Ish: natyajnoy shiftga chiroq teshigi" not in _lines(_room({}, lights=lights))


def test_a_cornice_keeps_its_lines_under_a_stretch_ceiling():
    lines = _lines(_room({**_stretch(), "cornice": {"id": "t160"}}))
    assert lines["Ish: galtel o'rnatish"].qty == 14.0


# --- radiators ---------------------------------------------------------------------------------

def _radiators(*sections, wall: str = "A") -> dict:
    return {"radiators": [{"id": f"r{i}", "wallId": wall, "positionMm": 1000, "sections": s} for i, s in enumerate(sections)]}


def test_radiators_bring_sections_kit_and_fitting():
    lines = _lines(_room(_radiators(7, 5)))
    sec = lines["Radiator seksiyasi (bimetall)"]
    assert (sec.qty, sec.unit, sec.unit_price_uzs, sec.category) == (12, "dona", 75_000, "santexnika")
    assert sec.formula == "7 + 5 = 12 seksiya × 75 000 so'm"
    assert _lines(_room(_radiators(7)))["Radiator seksiyasi (bimetall)"].formula == "7 seksiya × 75 000 so'm"
    kit = lines["Radiator ulash to'plami (kran, kronshteyn, quvur)"]
    assert (kit.qty, kit.unit, kit.unit_price_uzs) == (2, "komplekt", 200_000)
    work = lines["Ish: radiator o'rnatish"]
    assert (work.qty, work.unit, work.unit_price_uzs) == (2.0, "dona", 250_000)


def test_no_radiators_no_lines():
    assert not any("adiator" in label for label in _lines(_room({})))


@pytest.mark.parametrize("bad", [
    {"id": "x", "wallId": "Z", "sections": 5},          # a wall the room does not have
    {"id": "x", "wallId": "A", "sections": 0},
    {"id": "x", "wallId": "A", "sections": 2.5},
    {"id": "x", "wallId": "A", "sections": True},
    {"id": "x", "wallId": "A", "sections": 41},
    {"wallId": "A", "sections": 5},                      # no id
    "radiator",
])
def test_a_malformed_radiator_is_not_priced(bad):
    assert not any("adiator" in label for label in _lines(_room({"radiators": [bad]})))


# --- admin overrides ---------------------------------------------------------------------------

def test_admin_overrides_reprice_the_new_lines():
    no.set_overrides({"finish_work": {
        "stretch_ceiling.matte_m2_uzs": 33_000, "stretch_ceiling.work_m2_uzs": 27_000,
        "stretch_ceiling.work_light_hole_uzs": 35_000,
        "radiator.section_uzs": 90_000, "radiator.kit_uzs": 220_000, "radiator.work_uzs": 300_000,
    }})
    lines = _lines(_room({**_stretch(), **_radiators(6)}, lights=[{"id": "1", "type": "spotlight"}]))
    assert lines["Natyajnoy shift (mat)"].unit_price_uzs == 33_000
    assert lines["Ish: natyajnoy shift o'rnatish"].unit_price_uzs == 27_000
    assert lines["Ish: natyajnoy shiftga chiroq teshigi"].unit_price_uzs == 35_000
    assert lines["Radiator seksiyasi (bimetall)"].unit_price_uzs == 90_000
    assert lines["Radiator ulash to'plami (kran, kronshteyn, quvur)"].unit_price_uzs == 220_000
    assert lines["Ish: radiator o'rnatish"].unit_price_uzs == 300_000


def test_the_new_norms_are_named_and_editable():
    for path in ("stretch_ceiling.matte_m2_uzs", "stretch_ceiling.glossy_m2_uzs", "stretch_ceiling.work_m2_uzs",
                 "stretch_ceiling.work_light_hole_uzs", "radiator.section_uzs", "radiator.kit_uzs",
                 "radiator.work_uzs", "radiator.m2_per_section"):
        assert path in CATALOG["finish_work"]
        assert no.validate("finish_work", path, 2) is None
    assert no.validate("finish_work", "radiator.section_uzs", 2.5) == "butun son bo'lishi kerak"
    assert no.validate("finish_work", "radiator.m2_per_section", 1.5) is None


@pytest.mark.parametrize("label,ru", [
    ("Natyajnoy shift (mat)", "Натяжной потолок (матовый)"),
    ("Ish: radiator o'rnatish", "Работа: установка радиатора"),
])
def test_the_new_labels_are_translated(label, ru):
    assert localize_label(label, "ru") == ru


def test_the_new_formula_and_warning_are_translated():
    from app.services.smeta_text import localize_formula, localize_warning
    from app.services.smeta import STRETCH_NOTE

    assert localize_formula("7 + 5 = 12 seksiya × 75 000 so'm", "ru") == "7 + 5 = 12 секций × 75 000 сум"
    assert localize_formula("2 radiator × 200 000 so'm", "en") == "2 radiators × 200 000 UZS"
    assert localize_warning(STRETCH_NOTE, "en").startswith("Approximate: the wall profile")
