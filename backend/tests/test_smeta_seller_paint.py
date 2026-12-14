"""A shop's paint sold by the can (seller catalogue step 1, 2026-12-14).

A can-sold paint (unit dona, price per can, pack_qty litres or kg) is bought in whole cans at the
can's price; its own coverage (m² per litre/kg, one coat) wins over the paint norm; a kg can is
worked out in kg. The stand-in median compares litre paints by price per litre, whatever form
they are sold in, and leaves kg cans out (a kg price is not a litre price).
"""
from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest

from app.services.estimate_catalog import pick_median_finishes, unit_cost
from app.services.smeta_text import localize_formula
from tests.test_smeta_bathroom_e2e import STORE, TILE_600x300, estimate, room


def of(lines, _category):
    """The paint itself, not the painter's work line of the same category."""
    return [ln for ln in lines if ln.label.startswith("Bo'yoq:")]


def can(price, pack, pack_unit="litr", coverage=None, name="Polisan Interyer"):
    return SimpleNamespace(
        id=uuid.uuid4(), name_uz=name, category="boyoq", unit="dona", price_uzs=price, pack_qty=pack,
        pack_unit=pack_unit, coverage_m2=coverage, smeta_key=None, is_active=True, store=STORE,
        roll_width_cm=None, roll_length_m=None,
    )


# Wall C painted: 2.5 m × 2.7 m = 6.75 m², 2 coats; with no norm row, 9 m² per litre.
DESIGN = {"wallCoverings": {"ALL": TILE_600x300, "C": {"kind": "paint", "color": "#ffffff"}}}


def test_a_can_sold_paint_is_bought_in_whole_cans_at_the_can_price():
    [paint] = of(estimate(room(DESIGN), {"finish:boyoq": can(99_000, 2.5)}), "boyoq")
    assert (paint.qty, paint.unit, paint.unit_price_uzs, paint.subtotal_uzs) == (1, "dona", 99_000, 99_000)
    assert paint.formula.endswith("÷ 9.0 m²/litr = 1.5 litr → 1 banka (2.5 litr)")


def test_its_own_coverage_wins_over_the_norm():
    [paint] = of(estimate(room(DESIGN), {"finish:boyoq": can(30_000, 0.9, coverage=12)}), "boyoq")
    # 13.5 m² ÷ 12 = 1.125 l → 2 cans of 0.9 l
    assert (paint.qty, paint.subtotal_uzs) == (2, 60_000)
    assert "÷ 12.0 m²/litr = 1.1 litr → 2 banka (0.9 litr)" in paint.formula


def test_a_kg_can_is_worked_out_in_kg():
    [paint] = of(estimate(room(DESIGN), {"finish:boyoq": can(180_000, 14, "kg", coverage=6)}), "boyoq")
    assert (paint.qty, paint.unit, paint.subtotal_uzs) == (1, "dona", 180_000)
    assert paint.formula.endswith("÷ 6.0 m²/kg = 2.2 kg → 1 banka (14 kg)")


def test_the_kg_coverage_is_translated():
    ru = localize_formula("6.8 m² × 2 qatlam ÷ 6.0 m²/kg = 2.3 kg → 1 banka (14 kg)", "ru")
    assert "banka" not in ru and "m²/kg" not in ru


def test_a_picked_shop_can_prices_its_wall():
    mine = can(99_000, 2.5)
    r = room(DESIGN)
    r.surfaces = {"C": str(mine.id)}
    from app.services.smeta import compute_estimate
    [paint] = of(compute_estimate(r, {str(mine.id): mine}, {}, catalog={}).lines, "boyoq")
    assert (paint.qty, paint.subtotal_uzs, paint.material_id) == (1, 99_000, str(mine.id))


class TestMedian:
    @staticmethod
    def per_litre(price, name="Admin oq", pack=None):
        return SimpleNamespace(id=uuid.uuid4(), name_uz=name, category="boyoq", unit="litr", price_uzs=price,
                               pack_qty=pack, pack_unit="litr" if pack else None, smeta_key=None, is_active=True,
                               store=STORE)

    def test_a_litre_priced_row_with_a_can_size_is_compared_by_its_own_price(self):
        assert unit_cost(self.per_litre(40_000, pack=2.5)) == 40_000

    def test_a_can_is_compared_by_its_price_per_litre(self):
        assert unit_cost(can(100_000, 2.5)) == pytest.approx(40_000)

    def test_cans_join_the_median_and_kg_cans_do_not(self):
        rows = [self.per_litre(30_000, "A"), can(100_000, 2.5, name="B"),  # 40 000 / l
                self.per_litre(50_000, "C"), can(10_000, 14, "kg", coverage=6, name="kg")]
        assert pick_median_finishes(rows)["finish:boyoq"].name_uz == "B"

