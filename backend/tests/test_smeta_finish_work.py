"""The finisher's «Ish: ...» lines next to the wall, floor and ceiling materials (2026-12-05):
priced per m² (m for the skirting) from finish_work_norms.json, which the admin can override."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.services import norm_overrides as no
from app.services.smeta import compute_estimate

N = no.base("finish_work")


@pytest.fixture(autouse=True)
def _no_overrides():
    no.set_overrides({})
    yield
    no.set_overrides({})


def _wall(wall_id: str, length_m: float, elements: list | None = None) -> dict:
    return {"id": wall_id, "length": length_m, "elements": elements or []}


def _room(covering: dict, **overrides) -> SimpleNamespace:
    defaults = dict(
        name="Yotoqxona", room_type="bedroom",
        ceiling_h=2.7, floor_area=12.0, net_wall_area=37.8, perimeter=14.0, openings_count=0,
        geometry={"walls": [_wall("A", 4.0), _wall("B", 3.0), _wall("C", 4.0), _wall("D", 3.0)]},
        surfaces={"floor": "l1"},
        state={"wallCoverings": {"ALL": covering}},
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


def _material(mid: str, category: str, price_uzs: int) -> SimpleNamespace:
    return SimpleNamespace(id=mid, category=category, name_uz="Test", price_uzs=price_uzs, store=None, unit="m2")


def _norm(key: str, coverage: float = 9.0) -> SimpleNamespace:
    return SimpleNamespace(material_key=key, coverage_per_unit=coverage, coats=2, waste_factor=1.07, params=None)


MATERIALS = {"l1": _material("l1", "laminat", 120_000), "t1": _material("t1", "plitka", 150_000)}
NORMS = {k: _norm(k) for k in ("boyoq", "suvoq", "grunt", "shpatlyovka", "plintus", "oboy")}
NORMS["laminat"] = _norm("laminat", 2.13)
PAINT = {"kind": "paint", "color": "#fff"}


def _work(estimate) -> dict:
    return {ln.label: ln for ln in estimate.lines if ln.label.startswith("Ish:")}


def test_a_painted_bedroom_lists_the_work_for_every_finish():
    est = compute_estimate(_room(PAINT), MATERIALS, NORMS, current_state="xom")
    work = _work(est)
    walls = 37.8
    paint_m2 = 14.0 * 2.7  # the four walls, no openings
    expected = {
        "Ish: devorni suvoqlash": ("suvoq", walls, "m²", N["work_plaster_m2_uzs"]),
        "Ish: devorni gruntlash": ("grunt", walls, "m²", N["work_primer_m2_uzs"]),
        "Ish: devorni shpatlyovkalash": ("shpatlyovka", walls, "m²", N["work_putty_m2_uzs"]),
        "Ish: devorni bo'yash": ("boyoq", paint_m2, "m²", N["work_wall_paint_m2_uzs"]),
        "Ish: laminat yotqizish": ("laminat", 12.0, "m²", N["work_board_floor_m2_uzs"]),
        "Ish: plintus o'rnatish": ("plintus", 14.0, "m", N["work_skirting_m_uzs"]),
    }
    for label, (category, qty, unit, price) in expected.items():
        line = work[label]
        assert (line.category, line.unit, line.unit_price_uzs) == (category, unit, price), label
        assert line.qty == pytest.approx(qty, abs=0.01), label
        assert line.subtotal_uzs == round(round(qty, 2) * price), label
        assert not line.is_approximate
        assert line.formula.endswith("so'm") and " × " in line.formula
    assert "Ish: oboy yopishtirish" not in work


def test_the_total_rises_by_the_work_lines_exactly(monkeypatch):
    room = _room(PAINT)
    with_work = compute_estimate(room, MATERIALS, NORMS, current_state="xom")
    import app.services.smeta as smeta

    monkeypatch.setattr(smeta, "_finish_work_line", lambda *a, **k: None)
    without = compute_estimate(room, MATERIALS, NORMS, current_state="xom")
    new = {k: v for k, v in _work(with_work).items() if k not in _work(without)}
    added = sum(ln.subtotal_uzs for ln in new.values())
    assert len(new) == 6 and added > 0
    assert with_work.total_uzs - without.total_uzs == added
    # A plain bedroom had only the ceiling painter before.
    assert set(_work(without)) == {"Ish: shiftni bo'yash"}


def test_wallpaper_is_hung_by_the_net_wall_area():
    walls = [_wall("A", 4.0, [{"width": 0.9, "height": 2.0}]), _wall("B", 3.0), _wall("C", 4.0), _wall("D", 3.0)]
    room = _room({"kind": "oboy", "patternId": "plain"}, geometry={"walls": walls})
    work = _work(compute_estimate(room, MATERIALS, NORMS, current_state="tayyor"))
    line = work["Ish: oboy yopishtirish"]
    assert line.category == "oboy"
    assert line.qty == pytest.approx(14.0 * 2.7 - 1.8, abs=0.01)
    assert "Ish: devorni bo'yash" not in work
    # A finished room's prep is not redone, nor paid for.
    assert not {"Ish: devorni suvoqlash", "Ish: devorni gruntlash", "Ish: devorni shpatlyovkalash"} & set(work)


def test_a_tiled_bathroom_pays_for_each_job_once():
    tile = {"kind": "texture", "finish": "tile", "url": "/tiles/white.jpg"}
    room = _room(tile, name="Hammom", room_type="bathroom", surfaces={"floor": "t1"})
    est = compute_estimate(room, MATERIALS, NORMS, current_state="xom")
    labels = [ln.label for ln in est.lines if ln.label.startswith("Ish:")]
    assert len(labels) == len(set(labels)), labels
    work = set(labels)
    assert {"Ish: pol plitkasini terish", "Ish: devor plitkasini terish"} <= work
    # Tile is laid on plaster and primer, not on putty, paint or wallpaper, and the tiler lays the floor.
    assert not {"Ish: devorni shpatlyovkalash", "Ish: devorni bo'yash", "Ish: oboy yopishtirish",
                "Ish: laminat yotqizish", "Ish: parket yotqizish"} & work
    assert {"Ish: devorni suvoqlash", "Ish: devorni gruntlash"} <= work
    # The ceiling's painter keeps its own line; the walls' painter is not added.
    assert "Ish: shiftni bo'yash" in work


def test_an_admin_override_reprices_the_work():
    no.set_overrides({"finish_work": {"work_board_floor_m2_uzs": 55_000, "work_skirting_m_uzs": 20_000}})
    work = _work(compute_estimate(_room(PAINT), MATERIALS, NORMS, current_state="tayyor"))
    assert work["Ish: laminat yotqizish"].unit_price_uzs == 55_000
    assert work["Ish: laminat yotqizish"].subtotal_uzs == 12 * 55_000
    assert work["Ish: plintus o'rnatish"].unit_price_uzs == 20_000
    assert work["Ish: devorni bo'yash"].unit_price_uzs == N["work_wall_paint_m2_uzs"]


def test_a_board_ceiling_lists_its_frame_work_as_approximate():
    state = {"wallCoverings": {"ALL": PAINT}, "ceiling": {"design": "full_drop", "settings": {"strip": False}}}
    est = compute_estimate(_room(PAINT, state=state), MATERIALS, NORMS, current_state="tayyor")
    line = _work(est)["Ish: gipsokarton shift yig'ish"]
    assert line.category == "shift" and line.unit == "m²" and line.is_approximate
    assert line.unit_price_uzs == N["work_board_ceiling_m2_uzs"]


@pytest.mark.parametrize("lang", ["ru", "en"])
def test_every_new_work_label_is_translated(lang):
    from app.services.smeta_text import localize_label

    labels = ["Ish: devorni suvoqlash", "Ish: devorni gruntlash", "Ish: devorni shpatlyovkalash", "Ish: devorni bo'yash",
              "Ish: oboy yopishtirish", "Ish: laminat yotqizish", "Ish: parket yotqizish", "Ish: plintus o'rnatish",
              "Ish: gipsokarton shift yig'ish"]
    for label in labels:
        assert localize_label(label, lang) != label, label
