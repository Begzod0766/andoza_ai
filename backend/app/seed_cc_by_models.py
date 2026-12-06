"""Sketchfab 3-D models under CC BY 4.0 for the studio catalog, safe to run on a live database.

Run inside the backend container (deploy/remote-deploy.sh calls it on every deploy)::

    python -m app.seed_cc_by_models            # add the catalog versions not applied yet
    python -m app.seed_cc_by_models --dry-run  # say what would be added, write nothing

What this seeds
---------------
Generic furniture with a 3-D model and no shop, like ``app.seed_cc0_models``: a kids' bed, two
bathroom basins on stands, a kitchen wall cabinet and a range hood (hung on the wall), a shoe
rack, a hall wardrobe with a mirror, a dressing table, a TV stand, (catalog v2) an island hood
hung from the ceiling and (catalog v3: poly.pizza, CC BY 3.0, the licence named per item) a split
air conditioner's indoor unit, a children's wardrobe and a toy shelf. The difference is the
licence: CC BY 4.0 lets us use them commercially only if every model's author is credited where
it is used. So each row carries its credit in ``furniture.attribution`` (title, author, Sketchfab
link, licence and its link), and the public ``/mualliflar`` page lists the live ones
(``GET /api/v1/model-credits``). The sources are also in
``docs/research/2026-12-06-sketchfab-cc-by-modellar.md``.

The files sit in ``app/seed_data/cc_by_models/``: ``models/<slug>.glb`` (Sketchfab's GLB scaled to
metres, turned so its front faces +Z, centred on the floor, textures WebP at most 1024 px) and
``thumbs/<slug>.jpg`` (the card picture, rendered by the admin upload form's own
``convertFilesToGlb``).

``studio_assets`` are CC BY models the studio draws itself rather than catalog furniture: the
radiator's section (``frontend/public/models/cc-by/``, lib/radiator.ts). The seed adds no row for
them; ``app.services.model_credits`` hands their credit to ``GET /model-credits``.

When it runs
------------
As ``app.seed_cc0_models`` does, with its own marker: a ``seed_markers`` row ``cc_by_models_v<N>``
records the highest catalog version applied, and a deploy adds only the items newer than that.
A row an admin later deletes or renames is never put back, and a name already in the catalog
without a shop is skipped. If the seed fails, the files it uploaded are deleted again.
"""
from __future__ import annotations

import argparse
import asyncio
import logging
import uuid
from pathlib import Path

from sqlalchemy import select

from app.core.storage import delete_file, upload_file
from app.database import AsyncSessionLocal
from app.models.furniture import Furniture
from app.models.seed_marker import SeedMarker
# The compressed copies and fresh catalog caches (the credits list's included) after the commit.
from app.seed_cc0_models import Uploader, _after_commit, _stored, catalog_version, item_since, load_catalog

logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")
log = logging.getLogger(__name__)

VERSION_PREFIX = "cc_by_models_v"  # + the highest catalog version applied, e.g. cc_by_models_v1
DATA_DIR = Path(__file__).resolve().parent / "seed_data" / "cc_by_models"

GLB_KEY = "furniture/cc-by/{id}.glb"
THUMB_KEY = "furniture/cc-by/{id}_thumb.jpg"


def attribution(catalog: dict, item: dict) -> dict[str, str]:
    """The credit CC BY asks for, as the row keeps it and /mualliflar shows it."""
    return {
        "title": item["title"],
        "author": item["author"],
        "source_url": item["source_url"],
        # The file's licence (CC BY 4.0, Sketchfab's) unless the item names its own (poly.pizza's
        # Google Poly models are CC BY 3.0).
        "license": item.get("license", catalog["license"]),
        "license_url": item.get("license_url", catalog["license_url"]),
    }


async def _applied_version(session) -> int:
    rows = (await session.execute(select(SeedMarker))).scalars().all()
    versions = [int(m.key[len(VERSION_PREFIX):]) for m in rows
                if m.key.startswith(VERSION_PREFIX) and m.key[len(VERSION_PREFIX):].isdigit()]
    return max(versions, default=0)


async def _set_applied_version(session, version: int) -> None:
    for m in (await session.execute(select(SeedMarker))).scalars().all():
        if m.key.startswith(VERSION_PREFIX):
            await session.delete(m)
    session.add(SeedMarker(key=f"{VERSION_PREFIX}{version}"))
    await session.flush()


async def _apply(session, catalog: dict, data_dir: Path = DATA_DIR,
                 upload: Uploader | None = None, uploaded: list[str] | None = None,
                 after_version: int = 0, dry_run: bool = False) -> tuple[dict[str, int], list[str]]:
    """Insert the items newer than *after_version* that are not in the catalog yet; return
    the counts and the new rows' ids. Every storage key uploaded is appended to *uploaded*."""
    upload = upload or upload_file
    uploaded = uploaded if uploaded is not None else []
    counts = {"furniture": 0, "existing": 0}
    new_ids: list[str] = []
    for item in catalog["items"]:
        if item_since(item) <= after_version:
            continue
        existing = await session.scalar(
            select(Furniture).where(Furniture.store_id.is_(None), Furniture.name_uz == item["name_uz"])
        )
        if existing is not None:
            counts["existing"] += 1
            continue
        counts["furniture"] += 1
        if dry_run:
            log.info("Would add: %s (%s, %s), by %s", item["name_uz"], item["category"], item["room_type"], item["author"])
            continue
        file_id = uuid.uuid4()
        glb_key = GLB_KEY.format(id=file_id)
        glb_url = await upload((data_dir / "models" / f"{item['slug']}.glb").read_bytes(), glb_key,
                               content_type="model/gltf-binary")
        uploaded.append(glb_key)
        thumb_key = THUMB_KEY.format(id=file_id)
        thumb_url = await upload((data_dir / "thumbs" / f"{item['slug']}.jpg").read_bytes(), thumb_key,
                                 content_type="image/jpeg")
        uploaded.append(thumb_key)
        row = Furniture(
            store_id=None,
            category=item["category"],
            name_uz=item["name_uz"],
            price_uzs=item.get("price_uzs"),
            glb_key=_stored(glb_url, glb_key),
            thumbnail_key=_stored(thumb_url, thumb_key),
            room_type=item["room_type"],
            placement=item["placement"],
            model_yaw=item["model_yaw"],
            footprint_w=item["footprint_w"],
            footprint_d=item["footprint_d"],
            height_cm=item["height_cm"],
            styles=list(item["styles"]),
            styles_source="manual",
            attribution=attribution(catalog, item),
            is_active=True,
            status="approved",
        )
        session.add(row)
        await session.flush()
        new_ids.append(str(row.id))
        log.info("CC BY model added: %s (by %s)", item["name_uz"], item["author"])
    return counts, new_ids


async def _delete_files(keys: list[str]) -> None:
    for key in keys:
        try:
            await delete_file(key)
        except Exception as exc:
            log.warning("Could not delete %s: %s", key, exc)


async def seed_cc_by_models(dry_run: bool = False) -> dict:
    """Seed the catalog versions this database has not had yet; "status" says what happened."""
    catalog = load_catalog(DATA_DIR)
    version = catalog_version(catalog)
    uploaded: list[str] = []
    try:
        async with AsyncSessionLocal() as session:
            async with session.begin():
                applied = await _applied_version(session)
                if applied >= version:
                    return {"status": "already_seeded", "version": applied}
                counts, new_ids = await _apply(session, catalog, upload=upload_file, uploaded=uploaded,
                                               after_version=applied, dry_run=dry_run)
                if dry_run:
                    return {"status": "dry_run", "from_version": applied, "version": version, **counts}
                await _set_applied_version(session, version)
    except BaseException:
        await _delete_files(uploaded)
        raise
    await _after_commit(new_ids)
    return {"status": "seeded", "from_version": applied, "version": version, **counts}


async def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="Add the CC BY (Sketchfab) models to the studio catalog.")
    ap.add_argument("--dry-run", action="store_true", help="say what would be added, write nothing")
    args = ap.parse_args(argv)
    result = await seed_cc_by_models(dry_run=args.dry_run)
    print(f"CC BY models: {result}")


if __name__ == "__main__":
    asyncio.run(main())
