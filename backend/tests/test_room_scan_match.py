"""The scan-object -> catalog matcher: pure, no database."""
import json
import math
from pathlib import Path
from types import SimpleNamespace

import pytest
from uuid import uuid4

from app.services.room_scan_match import (
    MAX_ALTERNATIVES,
    SCAN_LABELS,
    CatalogPick,
    match_scan_objects,
)

FIX = json.loads((Path(__file__).parent / "fixtures" / "room_scan_old_room.json").read_text())
GEOM = FIX["geometry"]
OBJECTS = FIX["room_scan"]["objects"]
MEAN = (2.5, 2.0)


def row(category, name, w, d, h=None, placement="pol", **kw):
    return SimpleNamespace(id=uuid4(), category=category, name_uz=name, placement=placement,
                           footprint_w=w, footprint_d=d, height_cm=h, price_uzs=1_000_000,
                           thumbnail_key=None, model_yaw=0, **kw)


def obj(cat, index=0):
    return [o for o in OBJECTS if o["category"] == cat][index]


def run(objects, rows, kitchen=False):
    return match_scan_objects(objects, rows, GEOM, kitchen)


def one(o, rows, kitchen=False):
    return run([o], rows, kitchen)[0]


def test_sofa_maps_to_the_nearest_divan_either_orientation():
    a, b, c = row("divan", "A", 200, 90), row("divan", "B", 90, 205), row("divan", "C", 150, 80)
    m = one(obj("sofa"), [c, b, a])
    assert m.kind == "furniture" and m.match.furniture_id in (str(a.id), str(b.id))
    assert {p.furniture_id for p in m.alternatives} == {str(x.id) for x in (a, b, c)} - {m.match.furniture_id}
    assert m.alternatives[-1].furniture_id == str(c.id)


def test_each_furniture_category_reads_its_own_catalog_category():
    rows = [row("divan", "Divan", 200, 90), row("karavot", "Karavot", 160, 200),
            row("stol", "Stol", 140, 80), row("stul", "Stul", 45, 45), row("shkaf", "Shkaf", 80, 45)]
    for cat, want in (("bed", "karavot"), ("table", "stol"), ("chair", "stul"), ("storage", "shkaf")):
        m = one(obj(cat), rows)
        assert m.match is not None and m.match.category == want, cat


def test_low_storage_prefers_a_low_chest_over_a_tall_wardrobe():
    chest, tall = row("shkaf", "Komod", 80, 45, 55), row("shkaf", "Shkaf", 80, 50, 200)
    m = one(obj("storage", 0), [tall, chest])
    assert m.match.furniture_id == str(chest.id)
    assert m.alternatives[0].furniture_id == str(tall.id)


def test_storage_under_a_tv_matches_a_tv_stand():
    stand = row("boshqa", "TV tumba", 120, 45, 50)
    wardrobe = row("shkaf", "Shkaf", 95, 45, 50)  # in the 0.8 m storage's size class
    objs = [obj("storage", 1), obj("television")]
    m = run(objs, [stand, wardrobe])[0]
    assert m.match.furniture_id == str(stand.id)
    # the low storage that is not under the TV stays a wardrobe-kind
    m2 = one(obj("storage", 0), [stand, wardrobe])
    assert m2.match.furniture_id == str(wardrobe.id)


def test_appliances_are_matched_by_name_inside_boshqa():
    rows = [row("boshqa", "Muzlatkich Samsung", 65, 70, 180), row("boshqa", "Oshxona vityajkasi", 60, 50, 20),
            row("boshqa", "Gaz plita 60", 60, 60, 90), row("boshqa", "TV tumba", 110, 8, 65),
            row("boshqa", "Televizor 55", 110, 8, 65), row("boshqa", "Gilam", 60, 60)]
    assert one(obj("refrigerator"), rows).match.name.startswith("Muzlatkich")
    assert one(obj("stove"), rows).match.name == "Gaz plita 60"
    assert one(obj("television"), rows).match.name == "Televizor 55"
    tv_only_stand = [r for r in rows if r.name_uz != "Televizor 55"]
    assert one(obj("television"), tv_only_stand).match is None


def test_toilet_bathtub_and_bathroom_sink_match_fixture_rows():
    rows = [row("santexnika", "Unitaz Kompakt", 40, 65, 40), row("santexnika", "Vanna 170", 170, 75, 55),
            row("santexnika", "Rakovina 60", 60, 50, 85), row("boshqa", "Gilam", 60, 60)]
    assert one(obj("toilet"), rows).match.name == "Unitaz Kompakt"
    assert one(obj("bathtub"), rows).match.name == "Vanna 170"
    assert one(obj("sink"), rows).match.name == "Rakovina 60"


def test_washer_becomes_a_washer_entry_on_its_wall():
    m = one(obj("washer"), [row("boshqa", "Kir yuvish mashinasi", 60, 60, 85)])
    ids = {w["id"]: w["length"] for w in GEOM["walls"]}
    assert m.kind == "washer" and m.match is None and m.alternatives == []
    assert m.wall_id in ids and 0 <= m.position_mm <= ids[m.wall_id] * 1000
    assert m.wall_id == "1"  # washer stands at x=4.6, wall "1" is x=5
    assert m.label == SCAN_LABELS["washer"]


def test_sink_in_a_kitchen_becomes_a_kitchen_sink_entry():
    rows = [row("santexnika", "Rakovina 60", 60, 50, 85)]
    k = one(obj("sink"), rows, kitchen=True)
    assert k.kind == "kitchen_sink" and k.match is None and k.wall_id is not None
    assert k.label == "Moyka"
    assert one(obj("sink"), rows, kitchen=False).kind == "furniture"


def test_fireplace_stairs_other_are_unrecognised_and_unticked():
    stairs = dict(obj("other"), category="stairs", confidence="high")
    for o in (obj("fireplace"), stairs, obj("other")):
        m = one(o, [row("divan", "A", 200, 90)])
        assert m.kind == "unrecognised" and m.match is None and m.default_checked is False


def test_no_catalog_row_gives_no_match_and_unticked():
    m = one(obj("sofa"), [row("karavot", "K", 160, 200)])
    assert m.kind == "furniture" and m.match is None and m.default_checked is False
    assert m.alternatives == []


def test_wall_hung_row_only_for_an_object_touching_a_wall():
    hung = row("shkaf", "Osma shkaf", 80, 45, 50, placement="devor")
    shift = row("shkaf", "Shift", 80, 45, 50, placement="shift")
    against = dict(obj("storage", 0))  # x=0.3, against wall "3"
    floating = dict(against, x=2.5, y=2.0)
    assert one(against, [hung, shift]).match.furniture_id == str(hung.id)
    assert one(floating, [hung, shift]).match is None


def test_a_piece_out_of_the_size_class_is_never_the_match():
    # Since 2026-12-19 (f6bae692): a far-off size is no longer offered as the match; the object stays
    # a generic one of its scanned size, the piece is only an alternative.
    o = dict(obj("sofa"), width=3.0)
    a = row("divan", "A", 150, 90)
    m = one(o, [a])
    assert m.match is None and m.generic is True and m.default_checked is False
    assert [p.furniture_id for p in m.alternatives] == [str(a.id)]
    assert m.size_m["width"] == 3.0


def test_a_piece_in_the_size_class_wins_over_a_shape_hit_out_of_it():
    o = dict(obj("sofa"), width=2.0, depth=0.9, attributes=["SofaType.lShaped"])
    corner, plain = row("divan", "Burchakli divan", 300, 200), row("divan", "Divan", 190, 95)
    m = one(o, [corner, plain])
    assert m.match.furniture_id == str(plain.id) and m.generic is False
    assert m.alternatives[0].furniture_id == str(corner.id)


@pytest.mark.parametrize("w,d,ok", [
    (250, 90, True),    # longest side +25 %: still the same class
    (251, 90, False),
    (200, 72, True),    # short side −20 %
    (200, 70, False),
])
def test_size_class_is_25_percent_on_either_side(w, d, ok):
    o = dict(obj("sofa"), width=2.0, depth=0.9)
    m = one(o, [row("divan", "A", w, d)])
    assert (m.match is not None) is ok


# The real living room f6bae692 (2026-12-18): a 1.57 × 1.18 m rectangular table, 0.47 m high, became
# the oval «Jurnal stoli ERGO OVALE» (163 × 92 cm). The prod catalog's coffee tables of that day.
F6 = json.loads((Path(__file__).parent / "fixtures" / "room_scan_f6bae692.json").read_text())
F6_TABLES = [("Jurnal stoli ERGO OVALE", 163.1, 92.1, 45.0), ("Jurnal stoli ERGO Napoli", 112.0, 66.6, 45.0),
             ("Jurnal stoli, to'rtburchak", 120.2, 60.0, 39.0), ("Jurnal stoli, dumaloq", 130.1, 130.1, 49.1),
             ("Jurnal stoli Space", 161.0, 83.3, 75.0), ("Kofe stolchasi DIOUS Monica", 109.6, 53.8, 45.0)]


def test_real_scan_table_stays_generic_when_no_coffee_table_fits():
    rows = [row("stol", n, w, d, h) for n, w, d, h in F6_TABLES]
    table = F6["room_scan"]["objects"][1]
    [m] = match_scan_objects([table], rows, F6["geometry"], False)
    assert m.category == "table" and m.match is None and m.generic is True
    assert m.default_checked is False
    assert "Jurnal stoli ERGO OVALE" in [p.name for p in m.alternatives]
    assert m.size_m == {"width": 1.571, "depth": 1.177, "height": 0.465}
    # where it stands is the scan's own place (the Studio put the oval one there: x 465, y 301 mm)
    assert (m.x_mm, m.y_mm) == (465, 301)


def test_rectangular_scan_prefers_a_rectangular_piece_over_an_oval_one():
    oval = row("stol", "Jurnal stoli ERGO OVALE", 163.1, 92.1, 45.0)
    rect = row("stol", "Jurnal stoli Space", 161.0, 83.3, 45.0)
    table = {"category": "table", "x": 2.5, "y": 2.0, "width": 1.6, "depth": 0.9, "height": 0.45,
             "rotation": 0.0, "confidence": "high"}
    assert one(table, [oval, rect]).match.furniture_id == str(oval.id)  # no shape known: the size
    rect_scan = dict(table, attributes=["TableShapeType.rectangular", "TableType.unidentified"])
    m = one(rect_scan, [oval, rect])
    assert m.match.furniture_id == str(rect.id)
    assert m.alternatives[0].furniture_id == str(oval.id)


def test_small_difference_gets_a_scale_override():
    m = one(obj("sofa"), [row("divan", "A", 200, 90)])
    assert m.scale == 1.05 and m.size_differs is False
    exact = one(dict(obj("sofa"), width=2.0), [row("divan", "A", 200, 90)])
    assert exact.scale is None


def test_low_confidence_is_unticked():
    rows = [row("divan", "A", 200, 90)]
    assert one(obj("sofa"), rows).default_checked is True
    assert one(dict(obj("sofa"), confidence="low"), rows).default_checked is False
    w = one(dict(obj("washer"), confidence="low"), [])
    assert w.kind == "washer" and w.default_checked is False


def test_position_is_in_the_studio_frame_centred_on_the_vertex_mean():
    o = obj("table")
    m = one(o, [row("stol", "T", 140, 80)])
    assert m.x_mm == round((o["x"] - MEAN[0]) * 1000) and m.y_mm == round((o["y"] - MEAN[1]) * 1000)


def test_object_against_a_wall_faces_into_the_room():
    m = one(obj("sofa"), [row("divan", "A", 200, 90)])  # 0.45 m from wall "0" (inward normal +z)
    assert (math.sin(m.rotation), math.cos(m.rotation)) == (0.0, 1.0) or \
        math.cos(m.rotation) > 0.99
    # bed against wall "1" (x=5): inward normal is -x
    b = one(obj("bed"), [row("karavot", "K", 160, 200)])
    assert math.sin(b.rotation) < -0.99


def test_free_standing_object_faces_the_room_centre():
    o = dict(obj("table"), x=1.0, y=2.0, rotation=math.pi / 2)  # width along y, off every wall
    m = one(o, [row("stol", "T", 140, 80)])
    assert math.sin(m.rotation) > 0.99  # centre is at +x of the object


def test_outside_or_degenerate_object_is_clamped_inside_and_does_not_crash():
    far = dict(obj("sofa"), x=50.0, y=-20.0)
    zero = dict(obj("chair"), width=0.0, depth=-1.0, height=0)
    nan = dict(obj("table"), x=float("nan"))
    ms = run([far, zero, nan], [row("divan", "A", 200, 90), row("stul", "S", 45, 45), row("stol", "T", 140, 80)])
    assert len(ms) == 3
    for m in ms:
        assert -2500 <= m.x_mm <= 2500 and -2000 <= m.y_mm <= 2000
        assert math.isfinite(m.rotation)
    assert ms[0].x_mm == 2400 and ms[0].y_mm == -1900


def test_pick_from_row_and_alternatives_cap():
    r = row("divan", "A", 200, 90, 80)
    p = CatalogPick.from_row(r)
    assert p.furniture_id == str(r.id) and p.name == "A" and p.footprint_w == 200 and p.price_uzs == 1_000_000
    rows = [row("divan", f"D{i}", 200 + i, 90) for i in range(15)]
    m = one(obj("sofa"), rows)
    assert len(m.alternatives) == MAX_ALTERNATIVES


def test_furniture_carries_the_wall_it_touches_and_free_standing_has_none():
    hung = row("shkaf", "Osma shkaf", 80, 45, 50, placement="devor")
    against = dict(obj("storage", 0))  # against wall "3"
    floating = dict(against, x=2.5, y=2.0)
    assert one(against, [hung]).wall_id == "3"
    assert one(floating, [hung]).wall_id is None


def test_numeric_columns_arrive_as_decimal_from_postgres():
    """Numeric footprint/height columns come back as Decimal on real Postgres."""
    from decimal import Decimal
    rows = [row("divan", "A", Decimal("200.00"), Decimal("90.00"), Decimal("80.0")),
            row("divan", "B", Decimal("150.00"), Decimal("80.00"))]
    m = one(obj("sofa"), rows)
    assert m.match is not None and m.match.name == "A"
    assert isinstance(m.match.footprint_w, float) and isinstance(m.match.height_cm, float)


# ── office 24fffda9 (2026-12-19) ────────────────────────────────────────────────────────────
OF = json.loads((Path(__file__).parent / "fixtures" / "room_scan_24fffda9.json").read_text())
OF_OBJ = OF["room_scan"]["objects"]
TV_STAND = ("TV tumba, zamonaviy yog'och", 244.0, 52.0, 68.0)   # the prod pieces it picked
KIDS_CHAIR = ("FITZ KIDS bolalar stuli — Sariq", 44.6, 50.5, 80.0)


def _of(o, rows, room_type="ofis"):
    return match_scan_objects([o], rows, OF["geometry"], False, room_type)[0]


def test_a_tall_bookcase_is_not_a_tv_stand():
    shelf = next(o for o in OF_OBJ if o.get("subtype") == "shelf")   # 2.51 × 0.43 × 1.64
    m = _of(shelf, [row("shkaf", *TV_STAND)])
    assert m.match is None and m.generic is True
    assert [p.name for p in m.alternatives] == [TV_STAND[0]]


def test_a_tv_stand_is_never_a_match_away_from_a_tv():
    cabinet = next(o for o in OF_OBJ if o.get("subtype") == "cabinet")   # 2.16 × 0.47 × 0.90
    low_stand = row("shkaf", "TV tumba", 220.0, 48.0, 88.0)   # in the size class, height too
    assert _of(cabinet, [low_stand]).match is None
    komod = row("shkaf", "Komod", 220.0, 48.0, 88.0)
    assert _of(cabinet, [low_stand, komod]).match.name == "Komod"


def test_a_tv_stand_still_matches_storage_under_the_tv():
    tv = next(o for o in OF_OBJ if o["category"] == "television")
    stand = dict(tv, category="storage", width=1.8, depth=0.45, height=0.5)
    stand.pop("rotation"); stand["rotation"] = tv["rotation"]
    out = match_scan_objects([tv, stand], [row("shkaf", "TV tumba", 180.0, 45.0, 50.0)],
                             OF["geometry"], False, "ofis")
    assert out[1].match is not None and out[1].match.name == "TV tumba"


def test_a_kids_piece_only_in_a_kids_room():
    chair = OF_OBJ[6]   # 0.44 × 0.47 × 0.85, no attributes (the black chair by the window)
    rows = [row("stul", *KIDS_CHAIR)]
    assert _of(chair, rows).match is None
    assert _of(chair, rows, "bolalar").match is not None
    plain = row("stul", "Stul 1", 48.0, 50.0, 85.0)
    assert _of(chair, rows + [plain]).match.name == "Stul 1"
