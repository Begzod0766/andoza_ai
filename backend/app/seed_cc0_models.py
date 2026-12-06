"""Free (CC0) 3-D models for the studio catalog, safe to run on a live database.

Run inside the backend container (deploy/remote-deploy.sh calls it on every deploy)::

    python -m app.seed_cc0_models            # add the catalog versions not applied yet
    python -m app.seed_cc0_models --dry-run  # say what would be added, write nothing

What this seeds
---------------
Generic furniture with a 3-D model and no shop (``store_id`` null, ``price_uzs`` null,
``status`` approved), like the admin's own uploads: nightstands, chests of drawers, a kids'
desk, coffee tables, a TV unit, shelves, a stove, a kitchen dresser and a bathroom mirror. The models are
Poly Haven's, licensed CC0 (no attribution required); the sources are listed in
``docs/research/2026-12-06-cc0-poly-haven-modellar.md`` and in each catalog row.

The files sit in ``app/seed_data/cc0_models/``: ``models/<slug>.glb`` (Poly Haven's 1k glTF
packed into one GLB: centred on the floor, in metres, textures WebP at most 1024 px) and
``thumbs/<slug>.jpg`` (the card picture, rendered by the admin upload form's own
``convertFilesToGlb``). The seed uploads both, the way ``POST /admin/catalog/furniture``
does, then asks the converter for the compressed copy (``glb_opt_key``).

When it runs
------------
Once per catalog version: catalog.json has a ``version``, every item a ``since`` (default 1).
A ``seed_markers`` row ``cc0_models_v<N>`` records the highest version applied, and a
deploy adds only the items newer than that. A row an admin later deletes or renames is
therefore never put back. An item whose name is already in the catalog without a shop is
skipped, so a database that got the models by hand does not get them twice. Files are
uploaded inside the transaction's try: if the seed fails, the files it uploaded are
deleted again.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import logging
import uuid
from pathlib import Path
from typing import Awaitable, Callable

from sqlalchemy import select

from app.core.cache import cache_delete_prefix, get_redis
from app.core.storage import delete_file, upload_file
from app.database import AsyncSessionLocal
from app.models.furniture import Furniture
from app.models.seed_marker import SeedMarker

logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(message)s")
log = logging.getLogger(__name__)

VERSION_PREFIX = "cc0_models_v"  # + the highest catalog version applied, e.g. cc0_models_v1
DATA_DIR = Path(__file__).resolve().parent / "seed_data" / "cc0_models"

# Under furniture/cc0/, so these files are told from shop and admin uploads at a glance.
GLB_KEY = "furniture/cc0/{id}.glb"
THUMB_KEY = "furniture/cc0/{id}_thumb.jpg"

Uploader = Callable[..., Awaitable[str]]


def load_catalog(data_dir: Path = DATA_DIR) -> dict:
    return json.loads((data_dir / "catalog.json").read_text(encoding="utf-8"))


def catalog_version(catalog: dict) -> int:
    return int(catalog.get("version", 1))


def item_since(item: dict) -> int:
    return int(item.get("since", 1))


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


def _stored(url: str, key: str) -> str:
    """What the row keeps: the S3 URL when storage gave one, else the key (as the admin upload does)."""
    return url if url.startswith("http") else key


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
            log.info("Would add: %s (%s, %s)", item["name_uz"], item["category"], item["room_type"])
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
            # Set by hand, an empty list included (a stove suits every style): the style AI leaves it alone.
            styles_source="manual",
            is_active=True,
            status="approved",
        )
        session.add(row)
        await session.flush()
        new_ids.append(str(row.id))
        log.info("CC0 model added: %s", item["name_uz"])
    return counts, new_ids


async def _delete_files(keys: list[str]) -> None:
    for key in keys:
        try:
            await delete_file(key)
        except Exception as exc:
            log.warning("Could not delete %s: %s", key, exc)


async def _after_commit(new_ids: list[str]) -> None:
    """The compressed copies and fresh catalog caches; best-effort, the rows are committed."""
    from app.services.model_optimize_queue import enqueue_optimize

    for model_id in new_ids:
        enqueue_optimize("furniture", model_id)
    try:
        await cache_delete_prefix("furniture:")
    except Exception as exc:  # a stale list expires in 10 min
        log.warning("Could not clear the furniture cache: %s", exc)
    try:  # a one-shot script: close the pool before asyncio.run() closes the loop under it
        await get_redis().aclose()
    except Exception:
        pass


async def seed_cc0_models(dry_run: bool = False) -> dict:
    """Seed the catalog versions this database has not had yet; "status" says what happened."""
    catalog = load_catalog()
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
                if dry_run:  # nothing was added or uploaded
                    return {"status": "dry_run", "from_version": applied, "version": version, **counts}
                await _set_applied_version(session, version)
    except BaseException:
        # Nothing was committed, so no row points at these files: take them back out.
        await _delete_files(uploaded)
        raise
    await _after_commit(new_ids)
    return {"status": "seeded", "from_version": applied, "version": version, **counts}


async def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="Add the CC0 (Poly Haven) models to the studio catalog.")
    ap.add_argument("--dry-run", action="store_true", help="say what would be added, write nothing")
    args = ap.parse_args(argv)
    result = await seed_cc0_models(dry_run=args.dry_run)
    print(f"CC0 models: {result}")


if __name__ == "__main__":
    asyncio.run(main())
