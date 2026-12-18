"""RoomPlan iOS 17 data the phone now sends: sections (room kind) and object attributes.

The phone adds `roomSections` at the top of the RoomPlan JSON and `attributeValues`
("TableShapeType.circularElliptic") on each object. All of it is optional: a scan
from an older build or an iOS 15-16 phone parses and converts exactly as before.
"""
from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from app.schemas.room_scan import parse_captured_room
from app.services.room_scan_converter import convert_captured_room
from app.services.room_scan_match import match_scan_objects
from app.services.room_scan_subtype import scan_subtypes

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "captured_room_sample.json").read_text())


def _with(**extra) -> dict:
    raw = json.loads(json.dumps(FIXTURE))
    for k, v in extra.items():
        raw[k] = v
    return raw


def _with_attrs(*per_object: list) -> dict:
    raw = _with()
    for o, values in zip(raw["objects"], per_object):
        o["attributeValues"] = values
    return raw


# ── parsing ──────────────────────────────────────────────────────────────


def test_sections_are_read_from_room_sections():
    room = parse_captured_room(_with(roomSections=[{"label": "kitchen", "center": [1, -0.4, 2], "story": 1}]))
    assert len(room.sections) == 1
    s = room.sections[0]
    assert (s.label, s.center.x, s.center.z, s.story) == ("kitchen", 1, 2, 1)


def test_apples_own_sections_key_is_the_fallback():
    room = parse_captured_room(_with(sections=[{"label": "bedroom", "center": [0, 0, 0]}]))
    assert [s.label for s in room.sections] == ["bedroom"]
    assert room.sections[0].story == 0


def test_bad_sections_are_skipped_and_old_scans_have_none():
    assert parse_captured_room(_with()).sections == []
    room = parse_captured_room(_with(roomSections=[
        "x", {"label": 3, "center": [0, 0, 0]}, {"label": "kitchen"}, {"label": "kitchen", "center": [0, 0]},
    ]))
    assert room.sections == []


def test_attribute_values_are_kept_as_strings_and_junk_dropped():
    room = parse_captured_room(_with_attrs(
        ["TableShapeType.circularElliptic", "TableType.coffee", 5, "", "no dot", "TableType.coffee",
         "x" * 200 + ".y"],
        None,
    ))
    assert room.objects[0].attributes == ["TableShapeType.circularElliptic", "TableType.coffee"]
    assert room.objects[1].attributes == []


# ── subtype ──────────────────────────────────────────────────────────────


def test_subtypes_per_category():
    assert scan_subtypes("table", ["TableType.coffee", "TableShapeType.circularElliptic"]) == [
        "round_table", "coffee_table"]
    assert scan_subtypes("table", ["TableShapeType.rectangular", "TableType.dining"]) == ["dining_table"]
    assert scan_subtypes("table", ["TableShapeType.lShaped"]) == ["l_table"]
    assert scan_subtypes("sofa", ["SofaType.lShaped"]) == ["corner_sofa"]
    assert scan_subtypes("sofa", ["SofaType.lShapedExtension"]) == ["corner_sofa"]
    assert scan_subtypes("sofa", ["SofaType.singleSeat"]) == ["armchair"]
    assert scan_subtypes("sofa", ["SofaType.rectangular"]) == []
    assert scan_subtypes("chair", ["ChairType.swivel", "ChairLegType.star"]) == ["office_chair"]
    assert scan_subtypes("chair", ["ChairType.stool"]) == ["stool"]
    assert scan_subtypes("chair", ["ChairType.dining"]) == ["dining_chair"]
    assert scan_subtypes("storage", ["StorageType.shelf"]) == ["shelf"]
    assert scan_subtypes("storage", ["StorageType.cabinet"]) == ["cabinet"]


def test_unidentified_and_foreign_attributes_give_no_subtype():
    assert scan_subtypes("table", ["TableType.unidentified", "TableShapeType.unidentified"]) == []
    assert scan_subtypes("bed", ["TableType.coffee"]) == []
    assert scan_subtypes("table", []) == []


# ── conversion ───────────────────────────────────────────────────────────


def test_placements_carry_attributes_and_subtype():
    conv = convert_captured_room(parse_captured_room(_with_attrs(
        ["TableShapeType.circularElliptic"], ["ChairType.swivel"])))
    table, chair = conv.objects
    assert (table.category, table.subtype, table.attributes) == (
        "table", "round_table", ["TableShapeType.circularElliptic"])
    assert (chair.subtype, chair.attributes) == ("office_chair", ["ChairType.swivel"])


def test_old_scans_convert_with_no_subtype():
    conv = convert_captured_room(parse_captured_room(_with()))
    assert all(o.subtype is None and o.attributes == [] for o in conv.objects)
    assert "sections" not in conv.raw["captured"]
    assert all("attributes" not in o for o in conv.raw["captured"]["objects"])


def test_raw_capture_keeps_sections_and_attributes():
    raw = _with_attrs(["TableType.dining"], [])
    raw["roomSections"] = [{"label": "kitchen", "center": [1.23456, -0.4, 2], "story": 0}]
    captured = convert_captured_room(parse_captured_room(raw)).raw["captured"]
    assert captured["sections"] == [{"label": "kitchen", "center": [1.2346, -0.4, 2.0], "story": 0}]
    assert captured["objects"][0]["attributes"] == ["TableType.dining"]
    assert "attributes" not in captured["objects"][1]


# ── catalog matching ─────────────────────────────────────────────────────

GEOM = {"walls": [{"id": "A", "length": 4.0}, {"id": "B", "length": 4.0},
                  {"id": "C", "length": 4.0}, {"id": "D", "length": 4.0}],
        "vertices": [[0, 0], [4, 0], [4, 4], [0, 4]]}


def _row(category, name, w, d, h=None):
    return SimpleNamespace(id=uuid4(), category=category, name_uz=name, placement="pol",
                           footprint_w=w, footprint_d=d, height_cm=h, price_uzs=1_000_000,
                           thumbnail_key=None, model_yaw=0)


def _obj(cat, w, d, h, subtype=None, attributes=None):
    o = {"category": cat, "x": 2.0, "y": 2.0, "width": w, "depth": d, "height": h,
         "rotation": 0.0, "confidence": "high"}
    if subtype:
        o["subtype"] = subtype
    if attributes is not None:
        o["attributes"] = attributes
    return o


def test_a_round_table_prefers_a_round_model_over_a_closer_sized_box():
    box = _row("stol", "Stol Loft", 100, 100, 75)
    round_ = _row("stol", "Dumaloq stol", 120, 120, 75)
    m = match_scan_objects([_obj("table", 1.0, 1.0, 0.75, "round_table",
                                 ["TableShapeType.circularElliptic"])], [box, round_], GEOM, False)[0]
    assert m.match.furniture_id == str(round_.id)
    assert m.alternatives[0].furniture_id == str(box.id)
    assert m.subtype == "round_table"
    assert m.label == "Dumaloq stol"


def test_an_l_sofa_prefers_a_corner_sofa_and_a_single_seat_an_armchair():
    straight = _row("divan", "Divan Milano", 250, 95, 85)
    corner = _row("divan", "Burchakli divan Oslo", 280, 180, 85)
    chair = _row("divan", "Kreslo Nord", 85, 85, 90)
    m = match_scan_objects([_obj("sofa", 2.5, 0.95, 0.85, "corner_sofa", ["SofaType.lShaped"])],
                           [straight, corner, chair], GEOM, False)[0]
    assert m.match.furniture_id == str(corner.id)
    m = match_scan_objects([_obj("sofa", 0.9, 0.9, 0.9, "armchair", ["SofaType.singleSeat"])],
                           [straight, corner, chair], GEOM, False)[0]
    assert m.match.furniture_id == str(chair.id)
    assert m.label == "Kreslo"


def test_both_subtypes_of_a_round_coffee_table_count():
    plain_coffee = _row("stol", "Jurnal stoli", 60, 60, 45)
    # 70 cm: in the 60 cm table's size class (room_scan_match.SIZE_CLASS_RATIO)
    round_coffee = _row("stol", "Jurnal stoli dumaloq", 70, 70, 45)
    round_dining = _row("stol", "Dumaloq stol", 60, 60, 45)
    m = match_scan_objects(
        [_obj("table", 0.6, 0.6, 0.45, "round_table", ["TableShapeType.circularElliptic", "TableType.coffee"])],
        [plain_coffee, round_dining, round_coffee], GEOM, False)[0]
    assert m.match.furniture_id == str(round_coffee.id)


def test_no_fitting_model_falls_back_to_size_as_before():
    small, big = _row("stol", "Stol A", 100, 100, 75), _row("stol", "Stol B", 200, 100, 75)
    m = match_scan_objects([_obj("table", 1.0, 1.0, 0.75, "round_table",
                                 ["TableShapeType.circularElliptic"])], [big, small], GEOM, False)[0]
    assert m.match.furniture_id == str(small.id)
    assert m.subtype == "round_table"


def test_objects_stored_before_subtypes_match_as_before():
    small, big = _row("stol", "Dumaloq stol", 200, 100, 75), _row("stol", "Stol", 100, 100, 75)
    m = match_scan_objects([_obj("table", 1.0, 1.0, 0.75)], [small, big], GEOM, False)[0]
    assert m.match.furniture_id == str(big.id)
    assert m.subtype is None and m.label == "Stol"


# ── the kind of piece: a desk is not a coffee table, an office chair not a dining chair ─────────
# Office scan 2026-12-11: desks (1.6 / 1.9 / 1.6 m) came back as «Jurnal stoli Space» and a swivel
# chair as «Ovqatlanish stuli ERGO Jardin». Without a kind the match was by size alone.


def test_a_desk_height_table_prefers_a_desk_over_a_closer_sized_coffee_table():
    coffee = _row("stol", "Jurnal stoli Space", 160, 60, 55)
    desk = _row("stol", "Ish stoli Cluster", 170, 70, 80)
    m = match_scan_objects([_obj("table", 1.6, 0.6, 0.75)], [coffee, desk], GEOM, False)[0]
    assert m.match is not None and m.match.furniture_id == str(desk.id)
    assert [a.furniture_id for a in m.alternatives] == [str(coffee.id)]


def test_a_desk_prefers_a_desk_to_a_dining_table_and_both_to_a_coffee_table():
    coffee = _row("stol", "Jurnal stoli Space", 160, 80, 75)
    dining = _row("stol", "Ovqatlanish stoli Maria", 160, 80, 75)
    desk = _row("stol", "Ish stoli Practical", 130, 70, 76)
    m = match_scan_objects([_obj("table", 1.6, 0.8, 0.75)], [coffee, dining, desk], GEOM, False)[0]
    assert m.match.furniture_id == str(desk.id)
    assert [a.furniture_id for a in m.alternatives] == [str(dining.id), str(coffee.id)]


def test_a_desk_with_only_coffee_tables_in_the_catalog_gets_no_match_but_alternatives():
    coffee = _row("stol", "Jurnal stoli Space", 120, 60, 55)
    m = match_scan_objects([_obj("table", 1.6, 0.8, 0.75)], [coffee], GEOM, False)[0]
    assert m.kind == "furniture" and m.match is None and m.default_checked is False
    assert [a.furniture_id for a in m.alternatives] == [str(coffee.id)]
    assert m.size_differs is False and m.scale is None


def test_a_low_table_prefers_a_coffee_table_over_a_closer_sized_desk():
    desk = _row("stol", "Ish stoli Easy", 100, 50, 76)
    coffee = _row("stol", "Jurnal stoli Pluton", 120, 60, 45)
    m = match_scan_objects([_obj("table", 1.0, 0.5, 0.45)], [desk, coffee], GEOM, False)[0]
    assert m.match.furniture_id == str(coffee.id)


def test_an_office_chair_prefers_an_office_chair_over_a_closer_sized_dining_chair():
    dining = _row("stul", "Ovqatlanish stuli ERGO Jardin", 60, 60, 85)
    office = _row("stul", "Ofis stuli Chairman", 70, 70, 120)
    o = _obj("chair", 0.6, 0.6, 0.85, "office_chair", ["ChairType.swivel", "ChairLegType.star"])
    m = match_scan_objects([o], [dining, office], GEOM, False)[0]
    assert m.match.furniture_id == str(office.id)
    assert m.label == "Ofis stuli"


def test_an_office_chair_with_only_dining_chairs_gets_no_match_but_alternatives():
    dining = _row("stul", "Ovqatlanish stuli ERGO Jardin", 60, 60, 85)
    o = _obj("chair", 0.6, 0.6, 0.9, "office_chair")  # stored before attributes: subtype only
    m = match_scan_objects([o], [dining], GEOM, False)[0]
    assert m.match is None and m.default_checked is False
    assert [a.furniture_id for a in m.alternatives] == [str(dining.id)]


def test_a_chair_of_no_known_kind_still_matches_by_size():
    dining = _row("stul", "Ovqatlanish stuli ERGO Jardin", 60, 60, 85)
    m = match_scan_objects([_obj("chair", 0.6, 0.6, 0.9)], [dining], GEOM, False)[0]
    assert m.match.furniture_id == str(dining.id)
