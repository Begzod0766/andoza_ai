"""Catalog names from the phone QA of 2026-12 (K1 Russian furniture names, K12 file-named wallpapers).

    docker compose -f docker-compose.prod.yml exec -T api python scripts/qa_2026_12_catalog_fix.py            # dry run
    docker compose -f docker-compose.prod.yml exec -T api python scripts/qa_2026_12_catalog_fix.py --apply    # writes

The changes are listed in qa_2026_12_catalog_fix.json next to this file (and, readable, in
docs/qa/2026-12-katalog-malumot-ozgarishlari.md). A row is changed only while its name in the database is
still the one the list was made from ("from"): a name a seller or the admin has changed since is left
alone and reported. A furniture rename must not change the piece's role (`infer_role`, which lays the
studio out and picks the menus): one that would is refused. The dry run prints the same lines and writes
nothing; --apply writes all of them in one transaction. Run twice, the second run changes nothing.

Only run with --apply after the owner has approved the list (prod data, docs/qa).
"""
from __future__ import annotations

import argparse
import asyncio
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

DATA = Path(__file__).with_name("qa_2026_12_catalog_fix.json")


@dataclass(frozen=True)
class Change:
    table: str
    id: str
    field: str
    old: str
    new: str


@dataclass(frozen=True)
class Skip:
    table: str
    id: str
    reason: str


def plan(
    data: dict,
    furniture: dict[str, tuple[str, str]],
    wallpapers: dict[str, str],
    role_of: Callable[[str | None, str], str],
) -> tuple[list[Change], list[Skip]]:
    """What to write and what to leave, from the list and the rows as they are now.

    *furniture* maps id -> (category, name_uz); *wallpapers* id -> name. *role_of* is `infer_role`.
    """
    changes: list[Change] = []
    skips: list[Skip] = []

    def furniture_change(row_id: str, old: str, new: str) -> None:
        row = furniture.get(row_id)
        if row is None:
            skips.append(Skip("furniture", row_id, "not found"))
            return
        category, current = row
        if current == new:
            return  # already done
        if current != old:
            skips.append(Skip("furniture", row_id, f"name is now {current!r}, not {old!r}"))
            return
        if role_of(category, old) != role_of(category, new):
            skips.append(Skip("furniture", row_id, f"role would change: {role_of(category, old)} -> {role_of(category, new)}"))
            return
        changes.append(Change("furniture", row_id, "name_uz", old, new))

    for item in data.get("furniture_names", []):
        furniture_change(item["id"], item["from"], item["to"])
    for item in data.get("furniture_fields", []):
        if item["field"] != "name_uz":
            skips.append(Skip("furniture", item["id"], f"field {item['field']} is not handled"))
            continue
        furniture_change(item["id"], item["from"], item["to"])

    for item in data.get("wallpaper_names", []):
        current = wallpapers.get(item["id"])
        if current is None:
            skips.append(Skip("wallpapers", item["id"], "not found"))
        elif current == item["to"]:
            continue
        elif current != item["from"]:
            skips.append(Skip("wallpapers", item["id"], f"name is now {current!r}, not {item['from']!r}"))
        else:
            changes.append(Change("wallpapers", item["id"], "name", item["from"], item["to"]))
    return changes, skips


async def main(apply: bool) -> None:
    from sqlalchemy import select, update

    from app.database import engine
    from app.models.furniture import Furniture
    from app.models.wallpaper import Wallpaper
    from app.services.ai_designer import infer_role

    data = json.loads(DATA.read_text(encoding="utf-8"))
    async with engine.begin() as c:
        furniture = {str(r.id): (r.category, r.name_uz) for r in (await c.execute(select(Furniture.id, Furniture.category, Furniture.name_uz))).all()}
        wallpapers = {str(r.id): r.name for r in (await c.execute(select(Wallpaper.id, Wallpaper.name))).all()}
        changes, skips = plan(data, furniture, wallpapers, infer_role)
        for ch in changes:
            print(f"{'WRITE' if apply else 'DRY  '} {ch.table} {ch.id} {ch.field}: {ch.old!r} -> {ch.new!r}")
            if apply:
                model = Furniture if ch.table == "furniture" else Wallpaper
                await c.execute(update(model).where(model.id == ch.id).values({ch.field: ch.new}))
        for sk in skips:
            print(f"SKIP  {sk.table} {sk.id}: {sk.reason}")
        print(f"{len(changes)} change(s){' written' if apply else ' (dry run, nothing written)'}, {len(skips)} skipped")
        if not apply:
            await c.rollback()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="write the changes (default: dry run)")
    asyncio.run(main(parser.parse_args().apply))
