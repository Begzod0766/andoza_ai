"""The phone QA 2026-12 catalog renames: only rows still as listed change, and no piece changes its role."""
import importlib.util
import json
import sys
from pathlib import Path

_SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
_SPEC = importlib.util.spec_from_file_location("qa_2026_12_catalog_fix", _SCRIPTS / "qa_2026_12_catalog_fix.py")
script = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = script  # its dataclasses look themselves up there
_SPEC.loader.exec_module(script)


def _role(category, name):
    low = name.lower()
    if "ish stoli" in low or low.startswith("стол "):
        return "desk"
    return {"stol": "dining_table", "divan": "sofa"}.get(category, "decor")


DATA = {
    "furniture_names": [
        {"id": "a", "from": "Стол Nora", "to": "Ish stoli Nora"},
        {"id": "b", "from": "Диван Roma", "to": "Divan Roma"},
        {"id": "c", "from": "Стол Rivet", "to": "Stol Rivet"},
        {"id": "d", "from": "Диван Capri", "to": "Divan Capri"},
    ],
    "wallpaper_names": [
        {"id": "w1", "kind": "oboy", "from": "_ (21).jpeg", "to": "Oboy 21"},
        {"id": "w2", "kind": "oboy", "from": "_ (22).jpeg", "to": "Oboy 22"},
    ],
}


def test_renames_rows_still_as_listed():
    furniture = {"a": ("stol", "Стол Nora"), "b": ("divan", "Диван Roma"), "c": ("stol", "Стол Rivet")}
    changes, skips = script.plan(DATA, furniture, {"w1": "_ (21).jpeg", "w2": "Gulli"}, _role)
    assert [(c.table, c.id, c.new) for c in changes] == [
        ("furniture", "a", "Ish stoli Nora"), ("furniture", "b", "Divan Roma"), ("wallpapers", "w1", "Oboy 21"),
    ]
    reasons = {s.id: s.reason for s in skips}
    # "Stol Rivet" would read as a dining table, not the office desk it is: refused.
    assert reasons["c"].startswith("role would change")
    assert reasons["d"] == "not found"
    # A name changed since the list was made is left alone.
    assert "now 'Gulli'" in reasons["w2"]


def test_a_second_run_changes_nothing():
    furniture = {"a": ("stol", "Ish stoli Nora"), "b": ("divan", "Divan Roma")}
    changes, _ = script.plan({"furniture_names": DATA["furniture_names"][:2]}, furniture, {}, _role)
    assert changes == []


def test_the_list_is_well_formed():
    data = json.loads((_SCRIPTS / "qa_2026_12_catalog_fix.json").read_text(encoding="utf-8"))
    for key in ("furniture_names", "wallpaper_names"):
        ids = [i["id"] for i in data[key]]
        assert len(ids) == len(set(ids)), key
        assert all(i["from"] != i["to"] and i["to"].strip() for i in data[key]), key
