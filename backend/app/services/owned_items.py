"""Things the room already holds, brought in by a room scan (spec 2026-12-09).

An entry of ``room.state["furniture"]`` or ``room.state["washers"]`` is *owned* when it says
``owned: true`` (exactly). What the user decided about it:
  - ``removed: true``         -> "removed"   (goes out, nothing replaces it)
  - ``replacedBy: "<id>"``    -> "replaced"  (a new item stands in its place)
  - neither                   -> "stays"
The estimate prices an owned item's removal or move-out only; it never buys it.
"""
from __future__ import annotations

from typing import Literal

OwnedStatus = Literal["stays", "replaced", "removed"]


def is_owned(entry: object) -> bool:
    return isinstance(entry, dict) and entry.get("owned") is True


def owned_status(entry: object) -> OwnedStatus | None:
    if not is_owned(entry):
        return None
    assert isinstance(entry, dict)
    if entry.get("removed") is True:
        return "removed"
    if entry.get("replacedBy"):
        return "replaced"
    return "stays"


def scan_reviewed(room: object) -> bool:
    """The room has a scan whose owner went through the review step."""
    scan = getattr(room, "room_scan", None)
    return isinstance(scan, dict) and scan.get("review_done") is True


def explicit_finish_picked(room: object) -> bool:
    """The user chose a wall, floor or ceiling finish or a Demontaj item (not a default the estimate adds)."""
    from app.services.smeta import _design_state

    ds = _design_state(room)  # type: ignore[arg-type]
    coverings = ds.get("wallCoverings")
    if isinstance(coverings, dict) and any(
        isinstance(v, dict) and v.get("kind") != "plaster" for v in coverings.values()
    ):
        return True
    if ds.get("floorConfigured") is True:
        return True
    demolition = ds.get("demolition")
    if isinstance(demolition, dict) and (demolition.get("walls") or demolition.get("floor")):
        return True
    if isinstance(ds.get("plaster"), dict) or isinstance(ds.get("screed"), dict):
        return True
    ceiling = ds.get("ceiling")
    # The Studio's default ceiling is {design: "non_drop"}: only another design is a pick.
    if isinstance(ceiling, dict) and isinstance(ceiling.get("design"), str) and ceiling["design"] != "non_drop":
        return True
    surfaces = getattr(room, "surfaces", None)
    return isinstance(surfaces, dict) and any(surfaces.values())
