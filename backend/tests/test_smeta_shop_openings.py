"""A shop door or window picked on an opening in the Studio (seller catalogue step 2, 2026-12-14).

What these pin: the routers load the products picked on openings with the surfaces' ones
(``picked_product_ids``); each picked product becomes one «Eshik: …» / «Deraza: …» line by the
piece, as many as the openings that picked it, at the shop's price; a door product prices only a
door and a window product a window or a balcony door; an opening with no pick, an unloaded
(unapproved) product, or a borrowed (``bare``) opening adds nothing; the fitting work is unchanged.
"""
from __future__ import annotations

from types import SimpleNamespace

from app.services.smeta import compute_estimate, picked_product_ids
from tests.test_smeta_install_work import _room

DOOR_ID = "0b8f7c52-2d63-4d2b-9a4b-2a4f5e1c9d10"
WIN_ID = "6a1e3f0b-1c2d-4e5f-8a9b-0c1d2e3f4a5b"


def _mat(mid, category, price, name, unit="dona"):
    return SimpleNamespace(id=mid, category=category, unit=unit, price_uzs=price, name_uz=name,
                           pack_qty=None, pack_unit=None, smeta_key=None, store=SimpleNamespace(name="Eshik Mart"))


DOOR = _mat(DOOR_ID, "eshik", 1_450_000, "MDF eshik Oq")
WIN = _mat(WIN_ID, "deraza", 2_100_000, "PVX deraza")


def _door(**kw):
    return {"type": "eshik", "width": 0.8, "height": 2.0, **kw}


def _win(**kw):
    return {"type": "deraza", "width": 1.2, "height": 1.4, "sill_height": 0.9, **kw}


def _lines(room, materials):
    est = compute_estimate(room, materials, {}, current_state="tayyor", catalog={})
    return {ln.label: ln for ln in est.lines}


def test_picked_ids_cover_openings_once_each():
    room = _room({"A": [_door(shop_material_id=DOOR_ID)], "B": [_win(shop_material_id=WIN_ID), _win(shop_material_id=WIN_ID)],
                  "C": [_door(shop_material_id="not-a-uuid")]})
    assert picked_product_ids(room) == [DOOR_ID, WIN_ID]


def test_a_picked_door_and_two_windows_are_priced_by_the_piece():
    room = _room({"A": [_door(shop_material_id=DOOR_ID)], "B": [_win(shop_material_id=WIN_ID)],
                  "C": [_win(shop_material_id=WIN_ID)]})
    lines = _lines(room, {DOOR_ID: DOOR, WIN_ID: WIN})
    door = lines["Eshik: MDF eshik Oq"]
    assert (door.qty, door.unit, door.unit_price_uzs, door.subtotal_uzs) == (1, "dona", 1_450_000, 1_450_000)
    win = lines["Deraza: PVX deraza"]
    assert (win.qty, win.unit_price_uzs, win.subtotal_uzs) == (2, 2_100_000, 4_200_000)
    assert not door.is_approximate
    # The fitting work is still there.
    assert "Ish: eshik o'rnatish" in lines and "Ish: deraza o'rnatish" in lines


def test_a_balcony_door_takes_a_window_product():
    room = _room({"A": [{"type": "balkon", "width": 0.8, "height": 2.1, "shop_material_id": WIN_ID}]})
    assert _lines(room, {WIN_ID: WIN})["Deraza: PVX deraza"].qty == 1


def test_wrong_category_unloaded_or_bare_adds_nothing():
    room = _room({"A": [_door(shop_material_id=WIN_ID)], "B": [_win(shop_material_id=DOOR_ID)],
                  "C": [_door(shop_material_id=DOOR_ID, bare=True)], "D": [_door()]})
    lines = _lines(room, {DOOR_ID: DOOR, WIN_ID: WIN})
    assert not any(k.startswith(("Eshik:", "Deraza:")) for k in lines)
    # Not approved → the router never loaded it.
    room = _room({"A": [_door(shop_material_id=DOOR_ID)]})
    assert not any(k.startswith("Eshik:") for k in _lines(room, {}))


def test_a_product_not_sold_by_the_piece_is_ignored():
    odd = _mat(DOOR_ID, "eshik", 500_000, "Eski", unit="m2")
    room = _room({"A": [_door(shop_material_id=DOOR_ID)]})
    assert not any(k.startswith("Eshik:") for k in _lines(room, {DOOR_ID: odd}))


def test_no_pick_leaves_the_estimate_as_it_was():
    room = _room({"A": [_door()], "B": [_win()]})
    assert not any(k.startswith(("Eshik:", "Deraza:")) for k in _lines(room, {}))
