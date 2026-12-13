"""The 2026-12-13 catalog fix (skirting boards out of "laminat", the chair «10824»'s size): only rows
still as found change, and a second run changes nothing."""
import importlib.util
import sys
from decimal import Decimal
from pathlib import Path

_SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
_SPEC = importlib.util.spec_from_file_location("catalog_2026_12_13_fix", _SCRIPTS / "catalog_2026_12_13_fix.py")
script = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = script  # its dataclasses look themselves up there
_SPEC.loader.exec_module(script)

PVX = ("materials", "7118c61d-39f8-49c6-b6b3-083310cbe335")
POLI = ("materials", "4dbd86a8-4955-4565-b0e8-02252ed79ce0")
CHAIR = ("furniture", "147573ea-5282-4062-aa09-966fd94458ad")


def _as_found() -> dict:
    return {
        PVX: {"category": "laminat"},
        POLI: {"category": "laminat"},
        CHAIR: {"footprint_w": None, "footprint_d": None, "height_cm": None},
    }


def test_the_rows_as_found_get_every_change():
    changes, notes = script.plan(_as_found())
    assert notes == []
    assert [(c.table, c.field, c.new) for c in changes] == [
        ("materials", "category", "dekorativ"),
        ("materials", "category", "dekorativ"),
        ("furniture", "footprint_w", Decimal("54.66")),
        ("furniture", "footprint_d", Decimal("55.26")),
        ("furniture", "height_cm", Decimal("80.00")),
    ]


def test_a_second_run_changes_nothing():
    rows = {
        PVX: {"category": "dekorativ"},
        POLI: {"category": "dekorativ"},
        CHAIR: {"footprint_w": Decimal("54.66"), "footprint_d": Decimal("55.26"), "height_cm": Decimal("80")},
    }
    changes, notes = script.plan(rows)
    assert changes == [] and all("allaqachon" in n for n in notes)


def test_a_value_someone_changed_since_is_left_alone():
    rows = _as_found()
    rows[POLI] = {"category": "parket"}
    rows[CHAIR] = {"footprint_w": Decimal("60"), "footprint_d": None, "height_cm": None}
    changes, notes = script.plan(rows)
    assert {(c.id, c.field) for c in changes} == {
        (PVX[1], "category"), (CHAIR[1], "footprint_d"), (CHAIR[1], "height_cm"),
    }
    assert any("parket" in n for n in notes) and any("footprint_w" in n for n in notes)


def test_a_row_gone_or_no_longer_guarded_is_skipped():
    rows = _as_found()
    rows[PVX] = None
    changes, notes = script.plan(rows)
    assert PVX[1] not in {c.id for c in changes}
    assert any("topilmadi" in n for n in notes)
