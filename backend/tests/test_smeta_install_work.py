"""The fitter's «Ish: ...» lines (2026-12-05, part B): the cornice, the doors and windows in the
room's geometry, cabinet furniture and the kitchen set. Priced from finish_work_norms.json, which
the admin can override."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.services import norm_overrides as no
from app.services.smeta import compute_estimate, furniture_catalog_key
from app.services.smeta_text import localize_label

N = no.base("finish_work")


@pytest.fixture(autouse=True)
def _no_overrides():
    no.set_overrides({})
    yield
    no.set_overrides({})


def _wall(wall_id: str, length_m: float, elements: list | None = None) -> dict:
    return {"id": wall_id, "length": length_m, "elements": elements or []}


def _door(**extra) -> dict:
    return {"type": "eshik", "width": 0.9, "height": 2.1, **extra}


def _room(walls: dict | None = None, state: dict | None = None, **overrides) -> SimpleNamespace:
    walls = walls or {}
    defaults = dict(
        id="r1", name="Yotoqxona", room_type="bedroom",
        ceiling_h=2.7, floor_area=12.0, net_wall_area=37.8, perimeter=14.0, openings_count=0,
        geometry={"walls": [_wall(w, ln, walls.get(w)) for w, ln in (("A", 4.0), ("B", 3.0), ("C", 4.0), ("D", 3.0))]},
        surfaces={}, state=state or {},
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


def _work(room, catalog=None) -> dict:
    est = compute_estimate(room, {}, {}, current_state="tayyor", catalog=catalog or {})
    return {ln.label: ln for ln in est.lines if ln.label.startswith("Ish:")}


# --- B1: the cornice ---------------------------------------------------------------------------

def test_a_cornice_brings_its_fitting_work():
    work = _work(_room(state={"cornice": {"id": "t160"}}))
    line = work["Ish: galtel o'rnatish"]
    assert (line.qty, line.unit, line.unit_price_uzs, line.category) == (14.0, "m", 25_000, "shift")
    assert N["work_galtel_m_uzs"] == 25_000
    assert line.subtotal_uzs == 14 * 25_000
    assert line.formula == "14.00 m × 25 000 so'm"


def test_no_cornice_no_work():
    assert "Ish: galtel o'rnatish" not in _work(_room())
    assert "Ish: galtel o'rnatish" not in _work(_room(state={"cornice": None}))


# --- B2: doors and windows ---------------------------------------------------------------------

def test_doors_and_windows_are_installed():
    room = _room(walls={
        "A": [_door()],
        "B": [{"type": "deraza", "width": 1.2, "height": 1.5, "sill_height": 0.9}],
        "C": [_door()],
    })
    work = _work(room)
    door = work["Ish: eshik o'rnatish"]
    assert (door.qty, door.unit, door.unit_price_uzs, door.category) == (2, "dona", 500_000, "boshqa")
    assert not door.is_approximate
    window = work["Ish: deraza o'rnatish"]
    assert (window.unit, window.unit_price_uzs, window.category) == ("m²", 150_000, "boshqa")
    assert window.qty == pytest.approx(1.8)
    assert window.is_approximate


def test_a_balcony_opening_is_fitted_as_a_window_and_mm_sizes_are_read():
    room = _room(walls={"A": [{"type": "balkon", "width": 700, "height": 2100}]})
    assert _work(room)["Ish: deraza o'rnatish"].qty == pytest.approx(1.47)


def test_a_bare_doorway_has_no_door_to_fit():
    room = _room(walls={"A": [_door(bare=True)], "B": [{"type": "deraza", "width": 1.0, "height": 1.0, "bare": True}]})
    work = _work(room)
    assert "Ish: eshik o'rnatish" not in work
    assert "Ish: deraza o'rnatish" not in work


def test_a_door_shared_with_the_next_room_is_fitted_once():
    """One doorway between two rooms: the room that drew it stores it, the other only borrows
    it at render time (frontend lib/borrowedOpenings) and, when a stored copy of its own lines
    up with it, cuts that one ``bare``. So the door is fitted by its owner and not by the other room."""
    owner = _room(walls={"B": [_door()]})
    neighbour = _room(id="r2", name="Zal", walls={"D": [_door(bare=True)]})
    fitted = [
        _work(r).get("Ish: eshik o'rnatish") for r in (owner, neighbour)
    ]
    assert sum(ln.qty for ln in fitted if ln is not None) == 1
    assert fitted[0] is not None and fitted[1] is None


def test_no_openings_no_install_work():
    work = _work(_room())
    assert "Ish: eshik o'rnatish" not in work and "Ish: deraza o'rnatish" not in work


# --- B3: furniture and the kitchen set ---------------------------------------------------------

def _piece(pid: str, name: str, category: str, price: int = 1_000_000, width_cm: float = 100) -> SimpleNamespace:
    return SimpleNamespace(
        id=pid, name_uz=name, category=category, price_uzs=price, footprint_w=width_cm,
        is_active=True, store=None, image_url=None, thumbnail_key=None,
    )


def _furnished(*pieces: SimpleNamespace, placed: list | None = None):
    catalog = {furniture_catalog_key(p.id): p for p in pieces}
    placed = placed if placed is not None else [{"furniture_id": p.id} for p in pieces]
    return _room(state={"furniture": placed}), catalog


def test_cabinet_furniture_is_assembled():
    room, catalog = _furnished(_piece("w1", "Shkaf Nord", "shkaf"), _piece("k1", "Komod Lena", "shkaf"))
    line = _work(room, catalog)["Ish: mebel yig'ish"]
    assert (line.qty, line.unit, line.unit_price_uzs, line.category) == (2, "dona", 150_000, "jihoz")
    assert line.is_approximate


def test_two_of_one_piece_are_two_to_assemble():
    room, catalog = _furnished(_piece("b1", "Karavot Sofia", "karavot"),
                               placed=[{"furniture_id": "b1"}, {"furniture_id": "b1"}])
    assert _work(room, catalog)["Ish: mebel yig'ish"].qty == 2


def test_a_sofa_and_a_fridge_are_not_assembled():
    room, catalog = _furnished(
        _piece("s1", "Divan Oslo", "divan"),
        _piece("a1", "Kreslo Nord", "divan"),
        _piece("f1", "Muzlatgich Artel", "texnika"),
        _piece("v1", "Vanna Roca", "boshqa"),
        _piece("g1", "Gilam", "boshqa"),
    )
    assert "Ish: mebel yig'ish" not in _work(room, catalog)


def test_a_kitchen_set_is_assembled_by_the_metre():
    kitchen = _piece("ks", "Oshxona to'plami 1", "boshqa", price=12_000_000, width_cm=300)
    room, catalog = _furnished(kitchen, placed=[{"furniture_id": "ks", "lengthCm": 240}])
    work = _work(room, catalog)
    line = work["Ish: oshxona garniturasini yig'ish"]
    assert (line.qty, line.unit, line.unit_price_uzs, line.category) == (2.4, "m", 250_000, "jihoz")
    assert line.is_approximate
    assert "Ish: mebel yig'ish" not in work  # the set is not a piece of cabinet furniture too


def test_an_admin_override_reprices_the_fitting():
    no.set_overrides({"finish_work": {"work_door_uzs": 700_000}})
    assert _work(_room(walls={"A": [_door()]}))["Ish: eshik o'rnatish"].unit_price_uzs == 700_000


# --- B4: translation ---------------------------------------------------------------------------

NEW_LABELS = (
    "Ish: galtel o'rnatish", "Ish: eshik o'rnatish", "Ish: deraza o'rnatish",
    "Ish: mebel yig'ish", "Ish: oshxona garniturasini yig'ish",
)


@pytest.mark.parametrize("lang", ["ru", "en"])
@pytest.mark.parametrize("label", NEW_LABELS)
def test_every_new_install_work_label_is_translated(label, lang):
    assert localize_label(label, lang) != label
