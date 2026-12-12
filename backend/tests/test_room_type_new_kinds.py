"""Room types RoomPlan cannot name (2026-12-12): an office, a classroom, a hallway.

A LiDAR scan of a computer classroom came back `unidentified` and the room stayed
untyped; the app now asks, and these are the kinds a person can answer with.
"""
from __future__ import annotations

import importlib.util
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.services.ai_designer import (
    _ALWAYS_ROLES,
    _CATALOG_ROOM_TYPE,
    _ROOM_TYPE_PRESETS,
    room_type_in_prompt,
)
from app.services.room_type import ROOM_TYPES, guess_room_type
from app.services.smeta import _is_bathroom, _is_kitchen

_OLD = ("mehmonxona", "yotoqxona", "bolalar", "oshxona", "kabinet", "hammom", "balkon")
_NEW = ("dahliz", "ofis", "sinf")


def test_new_types_come_after_the_old_seven():
    assert ROOM_TYPES == _OLD + _NEW


@pytest.mark.parametrize(
    "name, expected",
    [
        ("Ofis", "ofis"),
        ("Офис", "ofis"),
        ("Office", "ofis"),
        ("Sinf xonasi", "sinf"),
        ("Kompyuter sinfi", "sinf"),
        ("Компьютерный класс", "sinf"),
        ("O'quv xonasi", "sinf"),
        ("Oʻquv xonasi", "sinf"),
        ("Classroom", "sinf"),
        ("Dahliz", "dahliz"),
        ("Koridor", "dahliz"),
        ("Коридор", "dahliz"),
        ("Прихожая", "dahliz"),
        ("Hallway", "dahliz"),
        # The old rules still win where they matched before.
        ("Кабинет информатики", "kabinet"),
        ("Zal", "mehmonxona"),
        ("Bolalar yotoqxonasi", "bolalar"),
    ],
)
def test_guess_new_types(name, expected):
    assert guess_room_type(name) == expected


@pytest.mark.parametrize("room_type", _NEW)
def test_new_types_have_no_plumbing(room_type):
    # Named like a wet room, typed as something else: the type decides.
    room = SimpleNamespace(room_type=room_type, name="Hammom oshxona")
    assert not _is_bathroom(room)
    assert not _is_kitchen(room)


@pytest.mark.parametrize(
    "prompt, expected",
    [
        ("zamonaviy ofis", "ofis"),
        ("современный офис", "ofis"),
        ("modern office", "ofis"),
        ("kompyuter sinfi", "sinf"),
        ("учебный класс", "sinf"),
        ("bright classroom", "sinf"),
        ("dahliz uchun", "dahliz"),
        ("уютная прихожая", "dahliz"),
        ("narrow hallway", "dahliz"),
        ("cozy home office", "kabinet"),  # a home office is still a study
    ],
)
def test_ai_designer_reads_new_types_in_a_prompt(prompt, expected):
    assert room_type_in_prompt(prompt) == expected


def test_ai_designer_furnishes_office_and_classroom_with_desks():
    for t in ("ofis", "sinf"):
        assert _CATALOG_ROOM_TYPE[t] == "mehmonxona"
        assert _ALWAYS_ROLES[t] == ("desk", "desk_chair", "shelf")
    assert set(_NEW) <= set(_ROOM_TYPE_PRESETS)


# ---- migration ------------------------------------------------------------ #

def _migration():
    path = next(Path(__file__).resolve().parents[1].glob("alembic/versions/1786000061_*.py"))
    spec = importlib.util.spec_from_file_location("m61", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_migration_chain_and_types():
    mod = _migration()
    assert (mod.revision, mod.down_revision) == ("1786000061", "1786000060")
    assert mod._OLD_TYPES == _OLD
    assert mod._TYPES == ROOM_TYPES


def test_migration_upgrade_widens_the_check(monkeypatch):
    mod = _migration()
    fake = MagicMock()
    monkeypatch.setattr(mod, "op", fake)
    mod.upgrade()
    fake.drop_constraint.assert_called_once_with("ck_rooms_room_type", "rooms", type_="check")
    name, table, cond = fake.create_check_constraint.call_args.args
    assert (name, table) == ("ck_rooms_room_type", "rooms")
    assert all(f"'{t}'" in cond for t in ROOM_TYPES)
    fake.execute.assert_not_called()  # no back-fill: existing rooms keep their type


def test_migration_downgrade_clears_new_types_first(monkeypatch):
    mod = _migration()
    calls = []
    fake = MagicMock()
    fake.execute.side_effect = lambda s: calls.append(("sql", s))
    fake.drop_constraint.side_effect = lambda *a, **k: calls.append(("drop", a[0]))
    fake.create_check_constraint.side_effect = lambda *a, **k: calls.append(("check", a[2]))
    monkeypatch.setattr(mod, "op", fake)
    mod.downgrade()
    assert [c[0] for c in calls] == ["sql", "drop", "check"]
    assert "SET room_type = NULL" in calls[0][1] and all(f"'{t}'" in calls[0][1] for t in _NEW)
    assert all(f"'{t}'" not in calls[2][1] for t in _NEW)
