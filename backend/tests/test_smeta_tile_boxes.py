"""Tile bought in whole boxes (review #22, 2026-12-20): a tile whose product states the m² one box
holds is rounded up to full boxes; one that states none keeps m² × 1.10, as before."""
from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest

from app.services.smeta import _tile_boxes, _tile_lines, compute_estimate
from tests.test_smeta_wall_tile import MEDIAN, TILE, room


def tile(unit="m2", price=210_000, pack_qty=None, pack_unit=None):
    return SimpleNamespace(
        id=uuid.uuid4(), name_uz="Kafel 30x60", category="plitka", unit=unit, price_uzs=price,
        pack_qty=pack_qty, pack_unit=pack_unit, smeta_key=None, is_active=True, image_url=None,
        store=SimpleNamespace(name="Kafel Uy"),
    )


def test_no_box_size_keeps_the_square_metres():
    assert _tile_boxes(5.12, tile(), 210_000) == (5.12, "m²", 210_000, "")


def test_a_box_size_in_another_unit_is_ignored():
    assert _tile_boxes(5.12, tile(pack_qty=8, pack_unit="dona"), 210_000)[:2] == (5.12, "m²")


def test_an_m2_priced_tile_buys_the_boxes_square_metres():
    qty, unit, price, tail = _tile_boxes(5.12, tile(pack_qty=1.44, pack_unit="m2"), 210_000)
    assert (qty, unit, price) == (pytest.approx(5.76), "m²", 210_000)  # 4 boxes × 1.44
    assert tail == " ÷ 1.44 m²/quti = 4 quti (5.76 m²)"


def test_a_box_priced_tile_is_counted_in_boxes_at_the_box_price():
    qty, unit, price, _ = _tile_boxes(13.2, tile(unit="dona", price=300_000, pack_qty=2, pack_unit="m2"), 150_000)
    assert (qty, unit, price) == (7, "quti", 300_000)  # the review's "2 m² box, 7 boxes"


def test_an_exact_fit_is_not_rounded_up_by_float_noise():
    assert _tile_boxes(2.88, tile(pack_qty=1.44, pack_unit="m2"), 1)[0] == pytest.approx(2.88)


def test_a_picked_wall_tile_with_a_box_size_is_bought_in_boxes():
    t = tile(pack_qty=1.44, pack_unit="m2")
    r = room({"ALL": {**TILE, "url": "https://cdn/seller/t.jpg", "shopMaterialId": str(t.id)}})
    est = compute_estimate(r, {str(t.id): t}, {}, catalog={"finish:plitka": MEDIAN})
    (line,) = [ln for ln in est.lines if ln.category == "plitka_devor"]
    need = round(9.0 * 2.7 * 1.10, 2)          # 26.73 m²
    boxes = -(-need // 1.44)                    # 19
    assert line.qty == pytest.approx(round(boxes * 1.44, 2))
    assert line.unit == "m²"
    assert f"= {int(boxes)} quti" in line.formula
    assert line.subtotal_uzs == round(boxes * 1.44 * 210_000)


def test_the_floor_tile_without_a_box_size_is_unchanged():
    r = room({})
    (line, *_) = _tile_lines(r, tile(), {})
    assert line.unit == "m²" and "quti" not in line.formula


def test_the_floor_tile_with_a_box_size_is_rounded_up_to_boxes():
    r = room({})
    t = tile(unit="dona", price=300_000, pack_qty=1.5, pack_unit="m2")
    (line, *_) = _tile_lines(r, t, {})
    assert line.unit == "quti"
    assert line.qty == 4                         # 5.0 m² × 1.10 = 5.5 m² → 4 boxes of 1.5
    assert line.subtotal_uzs == 1_200_000
    assert line.material_id == str(t.id)
