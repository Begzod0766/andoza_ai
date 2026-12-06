"""Credits for the CC BY models the studio draws itself, which have no catalog row to carry them.

CC BY 4.0 asks for the author's credit wherever a model is used. Catalog furniture carries it in
``furniture.attribution`` (``app.seed_cc_by_models``); the radiator's section is drawn by the studio
(``frontend/public/models/cc-by/``, lib/radiator.ts) and is no piece of furniture, so its credit is
read from ``studio_assets`` in the CC BY catalog file and ``GET /model-credits`` lists it beside the
rows' own (the /mualliflar page).
"""
from __future__ import annotations

import json
import uuid
from functools import lru_cache
from pathlib import Path

CATALOG_FILE = Path(__file__).resolve().parent.parent / "seed_data" / "cc_by_models" / "catalog.json"

# A fixed id per asset, so the page's list keys stay put between deploys.
_ASSET_NS = uuid.UUID("5b0d9c1e-6a3f-4d43-9a57-2c1f0e7b8a10")


@lru_cache(maxsize=1)
def _catalog() -> dict:
    return json.loads(CATALOG_FILE.read_text(encoding="utf-8"))


def studio_asset_credits(catalog: dict | None = None) -> list[dict]:
    """One credit per studio asset: the fields ``ModelCreditOut`` takes."""
    catalog = catalog if catalog is not None else _catalog()
    return [
        {
            "id": uuid.uuid5(_ASSET_NS, asset["slug"]),
            "name_uz": asset["name_uz"],
            "room_type": None,
            "thumbnail_url": asset.get("thumbnail_url"),
            "title": asset["title"],
            "author": asset["author"],
            "source_url": asset["source_url"],
            "license": catalog["license"],
            "license_url": catalog["license_url"],
        }
        for asset in catalog.get("studio_assets", [])
    ]
