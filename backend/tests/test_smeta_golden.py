"""Golden outputs of compute_estimate, captured on 2026-12-20 before app/services/smeta.py (4 500
lines) was split into the app.services.smeta package: the split was a refactor only, so every
line, quantity, price and total must come out exactly as it did.

tests/fixtures/smeta_golden.json holds the inputs of a set of compute_estimate calls the test suite
makes (rooms of every kind: bathroom, kitchen, living room; tiles, plumbing, furniture, lights,
stretch ceiling, radiators, owned items, shop products, construction stages, wiring runs), taken
as the tests passed them, and the estimate the unsplit engine returned for each. Inputs are
rebuilt as SimpleNamespace objects, the way the tests build their rooms and products.

When the engine's behaviour changes on purpose, regenerate the fixture rather than edit it:
``python tests/test_smeta_golden.py --regenerate`` re-runs every stored input through the current
engine and rewrites the expected outputs (review the diff before committing it).
"""
from __future__ import annotations

import dataclasses
import decimal
import json
import sys
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest

FIXTURE = Path(__file__).parent / "fixtures" / "smeta_golden.json"


def encode(o):
    """A value as plain JSON, keeping what JSON loses: float vs int, tuple vs list, UUID, Decimal,
    non-string dict keys, dataclass and object attributes."""
    if o is None or isinstance(o, (bool, int, str)):
        return o
    if isinstance(o, float):
        return {"__float__": repr(o)}
    if isinstance(o, decimal.Decimal):
        return {"__dec__": str(o)}
    if isinstance(o, uuid.UUID):
        return {"__uuid__": str(o)}
    if isinstance(o, (list, tuple)):
        return {"__seq__": type(o).__name__, "v": [encode(x) for x in o]}
    if isinstance(o, (set, frozenset)):
        return {"__set__": sorted(json.dumps(encode(x), sort_keys=True) for x in o)}
    if isinstance(o, dict):
        return {"__dict__": [[encode(k), encode(v)] for k, v in o.items()]}
    if dataclasses.is_dataclass(o):
        return {"__dc__": type(o).__name__, "v": {f.name: encode(getattr(o, f.name)) for f in dataclasses.fields(o)}}
    if isinstance(o, SimpleNamespace):
        return {"__ns__": {k: encode(v) for k, v in vars(o).items()}}
    if hasattr(o, "__dict__"):
        return {"__obj__": type(o).__name__,
                "v": {k: encode(v) for k, v in vars(o).items() if not k.startswith("_sa_")}}
    raise TypeError(f"cannot encode {type(o).__name__}")


def decode(o):
    if not isinstance(o, dict):
        return o
    if "__float__" in o:
        return float(o["__float__"])
    if "__dec__" in o:
        return decimal.Decimal(o["__dec__"])
    if "__uuid__" in o:
        return uuid.UUID(o["__uuid__"])
    if "__seq__" in o:
        items = [decode(x) for x in o["v"]]
        return tuple(items) if o["__seq__"] == "tuple" else items
    if "__set__" in o:
        return {decode(json.loads(x)) for x in o["__set__"]}
    if "__dict__" in o:
        return {decode(k): decode(v) for k, v in o["__dict__"]}
    if "__ns__" in o:
        return SimpleNamespace(**{k: decode(v) for k, v in o["__ns__"].items()})
    if "__obj__" in o:
        return SimpleNamespace(**{k: decode(v) for k, v in o["v"].items()})
    raise ValueError(f"unknown encoded value {sorted(o)}")


def _cases() -> list[dict]:
    return json.loads(FIXTURE.read_text())["cases"]


def _run(case: dict):
    from app.services.smeta import compute_estimate

    call = decode(case["input"])
    return encode(compute_estimate(*call["args"], **call["kwargs"]))


@pytest.mark.parametrize("case", _cases(), ids=lambda c: c["id"])
def test_compute_estimate_matches_the_unsplit_engine(case):
    assert _run(case) == case["output"]


def test_the_fixture_covers_every_kind_of_line():
    """A guard against a fixture regenerated from too few rooms: it must keep exercising the whole
    engine (each category of line the unsplit engine produced for these rooms)."""
    categories = set()
    for case in _cases():
        for line in case["output"]["v"]["lines"]["v"]:
            categories.add(line["__dc__"] and line["v"]["category"])
    assert len(_cases()) >= 30
    assert {"suvoq", "boyoq", "oboy", "plitka", "santexnika", "elektr", "chiroq", "jihoz", "shift"} <= categories


if __name__ == "__main__" and "--regenerate" in sys.argv:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    import tests.conftest  # noqa: F401  (the test environment variables the app's settings need)
    data = json.loads(FIXTURE.read_text())
    for c in data["cases"]:
        c["output"] = _run(c)
    FIXTURE.write_text(json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"regenerated {len(data['cases'])} cases")
