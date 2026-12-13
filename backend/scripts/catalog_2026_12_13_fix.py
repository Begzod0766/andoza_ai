"""Two catalog rows found wrong on 2026-12-13 (prod).

1. Skirting boards in a floor category. «PVX plintus 2.5 m» (Leroy Merlin Tashkent) and
   «Polistirol plintus 2.5 m» (Qurilish Bozori) sat in ``materials.category = 'laminat'``, so the
   Studio's laminate picker offered them as a floor. The estimate prices the skirting line by
   ``smeta_key = 'plintus'`` whatever the category (app.services.smeta, catalog.get("plintus")), so
   they move to ``'dekorativ'``, a category no floor or wall picker lists. Price, unit, pack and
   smeta_key stay as they are. (The materials list also leaves such rows out of a floor list now,
   app.routers.catalog, so the picker is right even before this runs.)
2. The chair «10824» (Leroy Merlin Tashkent) had no ``footprint_w``, ``footprint_d`` or
   ``height_cm``: the Studio printed «0×0 m». Its GLB (furniture/33f9411d-….glb) measures
   0.5466 × 0.5526 m across and 0.80 m tall (the bounding box of its meshes, Y up; model_yaw 180
   leaves width and depth where they are).

    cd /opt/andoza_ai
    docker compose -f docker-compose.prod.yml exec -T api python scripts/catalog_2026_12_13_fix.py           # dry run
    docker compose -f docker-compose.prod.yml exec -T api python scripts/catalog_2026_12_13_fix.py --apply   # writes

A row is changed only while it still holds the value the change was made from: one an admin or a
seller has changed since is left alone and reported. The dry run prints the same lines and writes
nothing; --apply writes all of them in one transaction. Run twice, the second run changes nothing.

Only run with --apply after the owner has approved the dry run (prod data).
"""
from __future__ import annotations

import argparse
import asyncio
from dataclasses import dataclass
from decimal import Decimal


@dataclass(frozen=True)
class FieldChange:
    table: str
    id: str
    label: str
    field: str
    old: object
    new: object


# (table, id, label, field, expected now, new)
CHANGES: list[tuple[str, str, str, str, object, object]] = [
    ("materials", "7118c61d-39f8-49c6-b6b3-083310cbe335", "PVX plintus 2.5 m", "category", "laminat", "dekorativ"),
    ("materials", "4dbd86a8-4955-4565-b0e8-02252ed79ce0", "Polistirol plintus 2.5 m", "category", "laminat", "dekorativ"),
    ("furniture", "147573ea-5282-4062-aa09-966fd94458ad", "10824 (stul)", "footprint_w", None, Decimal("54.66")),
    ("furniture", "147573ea-5282-4062-aa09-966fd94458ad", "10824 (stul)", "footprint_d", None, Decimal("55.26")),
    ("furniture", "147573ea-5282-4062-aa09-966fd94458ad", "10824 (stul)", "height_cm", None, Decimal("80.00")),
]

# What each table's row must still be for its change to be safe.
GUARDS = {
    "materials": "smeta_key = 'plintus'",
    "furniture": "glb_key = 'furniture/33f9411d-7f3c-4c98-a107-6db300ca1196.glb'",
}


def _same(a: object, b: object) -> bool:
    if a is None or b is None:
        return a is None and b is None
    if isinstance(a, (int, float, Decimal)) or isinstance(b, (int, float, Decimal)):
        return Decimal(str(a)) == Decimal(str(b))
    return str(a) == str(b)


def plan(rows: dict[tuple[str, str], dict | None]) -> tuple[list[FieldChange], list[str]]:
    """What to write and what to leave, from the rows as they are now (keyed by (table, id);
    None for a row that is missing or no longer passes its guard)."""
    changes: list[FieldChange] = []
    notes: list[str] = []
    for table, row_id, label, field, old, new in CHANGES:
        row = rows.get((table, row_id))
        if row is None:
            notes.append(f"  {table} {label} ({row_id[:8]}): topilmadi yoki o'zgargan ({GUARDS[table]}) — tegilmaydi")
            continue
        current = row.get(field)
        if _same(current, new):
            notes.append(f"  {table} {label}.{field} = {current} — allaqachon")
            continue
        if not _same(current, old):
            notes.append(f"  {table} {label}.{field} = {current!r}, kutilgani {old!r} — tegilmaydi")
            continue
        changes.append(FieldChange(table, row_id, label, field, old, new))
    return changes, notes


async def _rows(conn) -> dict[tuple[str, str], dict | None]:
    from sqlalchemy import text

    out: dict[tuple[str, str], dict | None] = {}
    for table, row_id, *_ in CHANGES:
        if (table, row_id) in out:
            continue
        r = (await conn.execute(
            text(f"SELECT * FROM {table} WHERE id = CAST(:id AS uuid) AND {GUARDS[table]}"), {"id": row_id}
        )).mappings().first()
        out[(table, row_id)] = dict(r) if r else None
    return out


async def main(argv: list[str] | None = None) -> None:
    from sqlalchemy import text

    from app.database import engine

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--apply", action="store_true", help="write (without it: a dry run)")
    args = ap.parse_args(argv)
    print("REJIM: " + ("--apply (yoziladi)" if args.apply else "dry-run (hech narsa yozilmaydi)"))

    async with engine.begin() as conn:
        changes, notes = plan(await _rows(conn))
        for n in notes:
            print(n)
        for c in changes:
            print(f"  {c.table} {c.label}.{c.field}: {c.old!r} -> {c.new!r}")
            if args.apply:
                await conn.execute(
                    text(f"UPDATE {c.table} SET {c.field} = :v WHERE id = CAST(:id AS uuid) AND {GUARDS[c.table]}"),
                    {"v": c.new, "id": c.id},
                )
        if not args.apply:
            await conn.rollback()
    print(f"jami: {len(changes)} ta o'zgarish" + (" yozildi" if args.apply else " (yozilmadi)"))
    if args.apply and changes:
        print("Eslatma: materiallar ro'yxati keshi 10 daqiqada o'zi yangilanadi (materials:v4:*).")


if __name__ == "__main__":
    asyncio.run(main())
