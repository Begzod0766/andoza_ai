"""One-off removal of the ten placeholder ustalar the deploy used to seed (QA #6).

Run inside the backend container::

    python -m app.remove_demo_ustalar --dry-run   # print what would change, write nothing
    python -m app.remove_demo_ustalar             # do it

Why
---
``app.seed_catalog`` and ``app.seeds`` each carried five made-up craftsmen, copied
from an early Flutter mock, and the deploy re-inserted any that were missing on every
run. Their phone numbers (+998901112201..05, +998901111101..05) are ordinary
Uzbek mobile numbers that may well belong to real people, and the app shows a "call"
button on every usta card. The seeders no longer write ustalar; this command takes
out the rows already in the database.

What it touches
---------------
Only a row whose (phone, name) is one of the ten seeded pairs below AND whose
``owner_user_id`` is null. A profile a real user runs, or a row an admin renamed into
somebody else, is listed as kept and left alone.

* No leads and no portfolio items -> the row is deleted.
* Otherwise -> ``is_active = false``. ``leads.usta_id`` and ``usta_portfolio.usta_id``
  are ``ON DELETE CASCADE``, so a delete would silently take a user's request with it.
  Inactive ustalar are filtered out of ``GET /ustalar`` already.

After a real run it drops the cached ``ustalar:*`` lists so the app stops showing
them now, not when the 10-minute TTL runs out. Running it again finds nothing to do.
"""
from __future__ import annotations

import argparse
import asyncio
import logging
from dataclasses import dataclass, field

from sqlalchemy import select

from app.core.cache import cache_delete_prefix
from app.database import AsyncSessionLocal
from app.models.lead import Lead
from app.models.usta import Usta
from app.models.usta_portfolio import UstaPortfolioItem

logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")
log = logging.getLogger(__name__)

# (phone, name) exactly as app/seed_catalog.py and app/seeds.py seeded them.
DEMO_USTALAR: tuple[tuple[str, str], ...] = (
    # app.seed_catalog
    ("+998901112201", "Akmal Yusupov"),
    ("+998901112202", "Dilnoza Rashidova"),
    ("+998901112203", "Sherzod Nazarov"),
    ("+998901112204", "Ravshan Tursunov"),
    ("+998901112205", "Botir Ergashev"),
    # app.seeds (app.seed_partners)
    ("+998901111101", "Sardor Karimov"),
    ("+998901111102", "Jahongir Toshmatov"),
    ("+998901111103", "Bekzod Ergashev"),
    ("+998901111104", "Ulugbek Nazarov"),
    ("+998901111105", "Dilnoza Yusupova"),
)

CACHE_PREFIX = "ustalar:"


@dataclass
class Result:
    deleted: list[Usta] = field(default_factory=list)
    deactivated: list[Usta] = field(default_factory=list)
    already_inactive: list[Usta] = field(default_factory=list)
    kept: list[Usta] = field(default_factory=list)  # demo phone, but owned or renamed

    @property
    def changed(self) -> bool:
        return bool(self.deleted or self.deactivated)


async def _ids_with_history(session, ids: list) -> set:
    if not ids:
        return set()
    found: set = set()
    for model in (Lead, UstaPortfolioItem):
        rows = await session.execute(select(model.usta_id).where(model.usta_id.in_(ids)))
        found.update(rows.scalars().all())
    return found


async def remove_demo_ustalar(session, *, dry_run: bool) -> Result:
    """Delete or deactivate the demo rows in *session*; the caller commits."""
    pairs = set(DEMO_USTALAR)
    phones = [phone for phone, _ in DEMO_USTALAR]
    rows = (await session.execute(select(Usta).where(Usta.phone.in_(phones)))).scalars().all()

    result = Result()
    demo: list[Usta] = []
    for usta in rows:
        if usta.owner_user_id is not None or (usta.phone, usta.name) not in pairs:
            result.kept.append(usta)
        else:
            demo.append(usta)

    with_history = await _ids_with_history(session, [u.id for u in demo])
    for usta in demo:
        if usta.id not in with_history:
            result.deleted.append(usta)
        elif usta.is_active:
            result.deactivated.append(usta)
        else:
            result.already_inactive.append(usta)

    if not dry_run:
        for usta in result.deleted:
            await session.delete(usta)
        for usta in result.deactivated:
            usta.is_active = False
    return result


def _report(result: Result, *, dry_run: bool) -> None:
    head = "DRY RUN — nothing written." if dry_run else "Done."
    print(head)
    for label, rows in (
        ("delete" if dry_run else "deleted", result.deleted),
        ("deactivate (has leads/portfolio)" if dry_run else "deactivated", result.deactivated),
        ("already inactive", result.already_inactive),
        ("kept (owned by a user or renamed)", result.kept),
    ):
        print(f"  {label}: {len(rows)}")
        for u in rows:
            print(f"    {u.phone}  {u.name}  id={u.id}")


async def main(argv: list[str] | None = None) -> Result:
    parser = argparse.ArgumentParser(prog="python -m app.remove_demo_ustalar")
    parser.add_argument("--dry-run", action="store_true", help="print what would change, write nothing")
    args = parser.parse_args(argv)

    async with AsyncSessionLocal() as session:
        result = await remove_demo_ustalar(session, dry_run=args.dry_run)
        if not args.dry_run and result.changed:
            await session.commit()

    if not args.dry_run and result.changed:
        # Post-commit, like the admin writes: a pre-commit drop could be refilled
        # from the old rows by a concurrent read.
        try:
            await cache_delete_prefix(CACHE_PREFIX)
        except Exception:  # noqa: BLE001 — the rows are gone; the cache only lags
            log.warning("Could not drop the %s* cache; it expires within 10 minutes", CACHE_PREFIX)

    _report(result, dry_run=args.dry_run)
    return result


if __name__ == "__main__":
    asyncio.run(main())
