"""What kind of table, sofa, chair or storage a LiDAR scan found (pure).

RoomPlan (iOS 17+) reports object attributes; the phone sends them as
``"<attribute type>.<case>"`` strings (``"TableShapeType.circularElliptic"``). They are
read here into the app's subtypes, most telling first: the first is the one stored as
``room_scan.objects[i].subtype`` and shown, all of them steer the catalog match.
``unidentified`` cases and attributes of another category give nothing.
"""
from __future__ import annotations

_SUBTYPES: dict[str, tuple[tuple[str, str], ...]] = {
    "table": (
        ("TableShapeType.circularElliptic", "round_table"),
        ("TableShapeType.lShaped", "l_table"),
        ("TableType.coffee", "coffee_table"),
        ("TableType.dining", "dining_table"),
    ),
    "sofa": (
        ("SofaType.lShaped", "corner_sofa"),
        ("SofaType.lShapedExtension", "corner_sofa"),
        ("SofaType.singleSeat", "armchair"),
    ),
    "chair": (
        ("ChairType.swivel", "office_chair"),
        ("ChairType.stool", "stool"),
        ("ChairType.dining", "dining_chair"),
    ),
    "storage": (
        ("StorageType.shelf", "shelf"),
        ("StorageType.cabinet", "cabinet"),
    ),
}


def scan_subtypes(category: str, attributes: list[str] | None) -> list[str]:
    """The subtypes of a scanned *category* object with these RoomPlan *attributes*, most telling first."""
    have = set(attributes or ())
    out: list[str] = []
    for value, subtype in _SUBTYPES.get(category, ()):
        if value in have and subtype not in out:
            out.append(subtype)
    return out
