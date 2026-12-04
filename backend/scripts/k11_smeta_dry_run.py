"""Phone QA 2026-12 K11, before and after, read-only: what the estimate charges for the parquet
stand-in, the plaster and the cable.

    python scripts/k11_smeta_dry_run.py                     # the shops' rows in seed_data/demo_stores
    docker compose exec -T api python scripts/k11_smeta_dry_run.py --db   # the live Material table

It never writes. With --db it runs one SELECT over the active laminat/parket rows (and the
"suvoq"/"kabel" keyed ones) and prints:

  * every board floor row by unit price, with the old stand-in (median of parquet alone) and the
    new one (median of laminate and parquet together) marked: the list to check for a data error
    (a laminate filed as parquet, a pack priced as a m²) before deciding anything about the data;
  * the QA living room (8 × 6 m, 2.8 m, one door, one window) priced before and after: the parquet
    stand-in with no product picked, a 15 mm plaster layer set in the Suvoq stage with no finish,
    and no electrical point placed.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
import uuid
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.estimate_catalog import pick_cheapest, pick_median_finishes, unit_cost  # noqa: E402
from app.services.smeta import BOARD_FLOOR_KEY, ELEC_CABLE_PRICE_UZS, _price_per, compute_estimate  # noqa: E402

DEMO = Path(__file__).resolve().parents[1] / "app/seed_data/demo_stores/catalog.json"
BOARD_CATEGORIES = ("laminat", "parket")


def _row(category, price, unit, name, store, smeta_key=None, pack_qty=None, pack_unit=None):
    return SimpleNamespace(
        id=uuid.uuid4(), category=category, price_uzs=int(price), unit=unit, name_uz=name or "",
        store=SimpleNamespace(name=store, id=None), smeta_key=smeta_key, pack_qty=pack_qty,
        pack_unit=pack_unit, is_active=True, roll_width_cm=None, roll_length_m=None,
    )


def demo_rows() -> list:
    data = json.loads(DEMO.read_text(encoding="utf-8"))
    return [
        _row(i["category"], i["price_uzs"], i.get("unit", "m2"), i.get("name_uz"), s["name"])
        for s in data["stores"] for i in s["items"]
        if i.get("kind") == "material" and i.get("category") in BOARD_CATEGORIES
    ]


async def db_rows() -> list:
    from sqlalchemy import or_, select
    from sqlalchemy.orm import selectinload

    from app.database import AsyncSessionLocal
    from app.models.material import Material

    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(Material).options(selectinload(Material.store)).where(
                Material.is_active.is_(True),
                or_(Material.category.in_(BOARD_CATEGORIES), Material.smeta_key.in_(("suvoq", "kabel"))),
            )
        )
        return [
            _row(str(m.category), m.price_uzs, str(m.unit), m.name_uz, m.store.name if m.store else "-",
                 m.smeta_key, float(m.pack_qty) if m.pack_qty else None, m.pack_unit)
            for m in result.scalars().all()
        ]


def living_room() -> SimpleNamespace:
    """The QA living room: 48 m², walls 8/6/8/6 m, 2.8 m high, one door and one window."""
    walls = [
        {"id": "A", "length": 8000, "elements": [{"type": "door", "width": 900, "height": 2050}]},
        {"id": "B", "length": 6000, "elements": [{"type": "window", "width": 1500, "height": 1500}]},
        {"id": "C", "length": 8000, "elements": []},
        {"id": "D", "length": 6000, "elements": []},
    ]
    gross = 28 * 2.8
    return SimpleNamespace(
        net_wall_area=round(gross - 0.9 * 2.05 - 1.5 * 1.5, 2), floor_area=48.0, perimeter=28.0,
        openings_count=2, ceiling_h=2.8, geometry={"walls": walls}, surfaces={}, furniture_layout=[],
        state={"designState": {"floorType": "parquet", "floorConfigured": True,
                               "floorPattern": {"id": "chevron"}, "plaster": {"thicknessMm": 15}}},
    )


def _fmt(n: float) -> str:
    return f"{int(round(n)):,}".replace(",", " ")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--db", action="store_true", help="read the live Material table (one SELECT, no writes)")
    args = ap.parse_args()
    rows = asyncio.run(db_rows()) if args.db else demo_rows()
    finishes = pick_median_finishes(rows)
    old, new = finishes.get("finish:parket"), finishes.get(BOARD_FLOOR_KEY)

    print(f"Board floor rows ({'live DB' if args.db else 'seed_data/demo_stores'}): "
          f"{sum(r.category == 'laminat' for r in rows)} laminat, {sum(r.category == 'parket' for r in rows)} parket")
    boards = sorted((r for r in rows if r.category in BOARD_CATEGORIES and r.unit == "m2"), key=unit_cost)
    for r in boards:
        mark = "  <- OLD stand-in (parket median)" if r is old else "  <- NEW stand-in (board median)" if r is new else ""
        print(f"  {r.category:7} {_fmt(unit_cost(r)):>10} so'm/m2  {r.store.name[:14]:14} {r.name_uz[:60]}{mark}")
    odd = [r for r in rows if r.category in BOARD_CATEGORIES and r.unit != "m2"]
    print(f"Rows not sold by the m2 (never a stand-in, check them): {len(odd)}")
    for r in odd:
        print(f"  {r.category:7} {_fmt(r.price_uzs):>10} so'm/{r.unit}  {r.store.name[:14]:14} {r.name_uz[:60]}")

    base = {**pick_cheapest(rows), **finishes}
    room = living_room()
    before_cat = {k: v for k, v in base.items() if k != BOARD_FLOOR_KEY}
    after = compute_estimate(room, {}, {}, catalog=base)
    before = compute_estimate(room, {}, {}, catalog=before_cat)
    floor_b = next(ln for ln in before.lines if ln.category == "laminat")
    floor_a = next(ln for ln in after.lines if ln.category == "laminat")
    print("\nQA living room, 48 m2 (no floor product picked, 15 mm plaster, no electrical point):")
    print(f"  1. parquet stand-in  before {_fmt(floor_b.unit_price_uzs)} so'm/m2 -> {_fmt(floor_b.subtotal_uzs)} so'm "
          f"({floor_b.label})")
    print(f"                       after  {_fmt(floor_a.unit_price_uzs)} so'm/m2 -> {_fmt(floor_a.subtotal_uzs)} so'm "
          f"({floor_a.label})")
    plaster = [ln for ln in after.lines if ln.category == "suvoq"]
    for ln in plaster:
        print(f"  2. plaster           before no line -> after {ln.label}: {ln.formula} = {_fmt(ln.subtotal_uzs)} so'm")
    cable_after = [ln for ln in after.lines if ln.label.startswith("Elektr kabel")]
    per_m = _price_per(base.get("kabel"), "m") or ELEC_CABLE_PRICE_UZS
    print(f"  3. cable             before 8 points x 8.0 m x 1.15 = 74 m x {_fmt(per_m)} = {_fmt(74 * per_m)} so'm (guessed)"
          f" -> after {'no line' if not cable_after else cable_after[0].formula}")
    print(f"  total (this engine, after): {_fmt(after.total_uzs)} so'm")


if __name__ == "__main__":
    main()
