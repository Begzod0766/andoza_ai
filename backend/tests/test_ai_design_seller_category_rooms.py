"""Seller furniture types in the AI designer's menu (#555's type -> room rules).

A seller's office or children's piece is filed under no room. Taken as "every room", the
designer could offer an office desk for a bathroom or a cot for the parents' bedroom.
"""
from __future__ import annotations

import pytest

from app.services import ai_designer as ad


@pytest.fixture(autouse=True)
def _keep_catalog_order(monkeypatch):
    monkeypatch.setattr("app.services.ai_designer.random.shuffle", lambda items: None)


ITEMS = [
    {"id": "desk", "name_uz": "Ofis stoli Pro", "category": "ofis", "room_type": None, "placement": "pol"},
    {"id": "cot", "name_uz": "Beshik Mini", "category": "bolalar", "room_type": None, "placement": "pol"},
    {"id": "kids-bed", "name_uz": "Karavot Kid", "category": "bolalar", "room_type": "yotoqxona", "placement": "pol"},
    {"id": "rug", "name_uz": "Gilam", "category": "gilam", "room_type": None, "placement": "pol"},
]


def _offered(room_type):
    _, by_label = ad.furniture_menu(ITEMS, room_type)
    return {v["id"] for v in by_label.values()}


@pytest.mark.parametrize("room_type", ["hammom", "oshxona", "dahliz"])
def test_office_and_kids_pieces_stay_out_of_wet_rooms_and_hallway(room_type):
    offered = _offered(room_type)
    assert not offered & {"desk", "cot", "kids-bed"}
    assert "rug" in offered


@pytest.mark.parametrize("room_type", ["mehmonxona", "yotoqxona", "kabinet", "ofis"])
def test_office_piece_fits_living_rooms_and_studies(room_type):
    assert "desk" in _offered(room_type)


@pytest.mark.parametrize("room_type", ["mehmonxona", "yotoqxona", "ofis", None])
def test_kids_pieces_only_in_a_childrens_room(room_type):
    assert not _offered(room_type) & {"cot", "kids-bed"}


def test_childrens_room_offers_kids_pieces():
    assert {"cot", "kids-bed"} <= _offered("bolalar")


def test_untyped_room_still_takes_office_piece():
    assert "desk" in _offered(None)
