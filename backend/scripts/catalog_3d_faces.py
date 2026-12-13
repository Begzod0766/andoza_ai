"""Catalogue floor and wall products get their own face in the Studio's 3D view (2026-12-13).

    docker compose -f docker-compose.prod.yml exec -T api python scripts/catalog_3d_faces.py            # dry run
    docker compose -f docker-compose.prod.yml exec -T api python scripts/catalog_3d_faces.py --apply    # writes

An admin or demo tile/board row keeps its image as a picture of the product, so the Studio used
to draw none of them (Material.texture_url). Most of those pictures are in fact a flat shot of the
surface: a tile's face, or several planks of the board. catalog_3d_faces.json, next to this file,
lists every such row with what was decided after looking at its picture:

* ``faces``: the picture is the surface. ``crop`` (x0, y0, x1, y1, px) cuts the part without a
  brand label, handle hole or dark edge. The cut is saved as its own face file under
  ``materials/faces/<id>.webp`` (a board's with the shop light evened out) and becomes the row's ``texture_key``; ``image_url`` stays the
  product picture. A tile gives its size from the name (``tile_mm``) and where it goes
  (``surface``). A board gives the real floor area the cut shows (``face_mm``), measured from the
  seams between planks (``plank_px`` per ``plank_mm``; the plank width is from the name or the
  label in the photo, ``plank_from``).
* ``sizes``: a tile whose picture is no surface but whose name gives its size: the size only.
* ``no_face``: the picture is not a usable surface (a room, a single board on white, a shot at an
  angle) or its size could not be read; it stays an estimate-only product. Listed with the reason.

A row changes only while it is still as listed: an admin row (no seller) with the same
``image_url``, and a ``texture_key`` that is unset or a generated pattern key. A tile size or
surface already on the row is kept. The dry run reads every picture and cuts it in memory, prints
the table and writes nothing; --apply writes the face files and the rows in one transaction.
Run twice, the second run changes nothing.

Only run with --apply after the owner has approved the table (prod data).
"""
from __future__ import annotations

import argparse
import asyncio
import io
import json
from dataclasses import dataclass, field
from pathlib import Path

DATA = Path(__file__).with_name("catalog_3d_faces.json")
FACE_KEY_PREFIX = "materials/faces/"  # app.models.material.FACE_KEY_PREFIX
MEDIA_PREFIX = "/media/"


@dataclass(frozen=True)
class Row:
    """A materials row as it is now."""

    name: str
    image_url: str | None
    texture_key: str | None
    from_shop: bool
    tile_w_mm: int | None = None
    tile_h_mm: int | None = None
    surface: str | None = None
    face_w_mm: int | None = None
    face_h_mm: int | None = None


@dataclass
class Change:
    id: str
    name: str
    image_url: str
    crop: tuple[int, int, int, int] | None  # None: a tile size only, no face file
    texture_key: str | None
    values: dict = field(default_factory=dict)  # the columns to write, texture_key included


@dataclass(frozen=True)
class Skip:
    id: str
    name: str
    reason: str


def face_key(material_id: str) -> str:
    return f"{FACE_KEY_PREFIX}{material_id}.webp"


def _key_is_free(key: str | None, material_id: str) -> bool:
    """Unset, a generated pattern name (seed rows: "parquet", "tile_ceramic"), or this row's face."""
    return not key or "/" not in key or key == face_key(material_id)


def plan(data: dict, rows: dict[str, Row]) -> tuple[list[Change], list[Skip]]:
    """What to write and what to leave, from the list and the rows as they are now."""
    changes: list[Change] = []
    skips: list[Skip] = []
    for f in data.get("faces", []):
        mid, row = f["id"], rows.get(f["id"])
        if row is None:
            skips.append(Skip(mid, f["name"], "not found"))
            continue
        if row.from_shop:
            skips.append(Skip(mid, row.name, "a seller's row now: its own photo rules"))
            continue
        if row.image_url != f["image_url"]:
            skips.append(Skip(mid, row.name, f"image is now {row.image_url!r}, not the one looked at"))
            continue
        if not _key_is_free(row.texture_key, mid):
            skips.append(Skip(mid, row.name, f"texture_key is now {row.texture_key!r}"))
            continue
        key = face_key(mid)
        values: dict = {"texture_key": key}
        if "tile_mm" in f:
            w, h = sorted(int(v) for v in f["tile_mm"])
            if row.tile_w_mm is None:
                values.update(tile_w_mm=w, tile_h_mm=h)
            if row.surface is None and f.get("surface"):
                values["surface"] = f["surface"]
        if "face_mm" in f:
            fw, fh = (int(v) for v in f["face_mm"])
            values.update(face_w_mm=fw, face_h_mm=fh)
        current = {k: getattr(row, k) for k in values}
        current["texture_key"] = row.texture_key
        if current == values:
            continue  # already done
        changes.append(Change(mid, row.name, row.image_url, tuple(f["crop"]), key, values))
    for f in data.get("sizes", []):
        mid, row = f["id"], rows.get(f["id"])
        if row is None:
            skips.append(Skip(mid, f["name"], "not found"))
            continue
        if row.from_shop or row.tile_w_mm is not None:
            continue  # the seller's, or a size already given
        w, h = sorted(int(v) for v in f["tile_mm"])
        changes.append(Change(mid, row.name, row.image_url or "", None, None, {"tile_w_mm": w, "tile_h_mm": h}))
    for s in data.get("no_face", []):
        row = rows.get(s["id"])
        skips.append(Skip(s["id"], row.name if row else s["name"], s["reason"]))
    return changes, skips


def cut_face(src: bytes, crop: tuple[int, int, int, int], flatten: bool = False) -> tuple[bytes, tuple[int, int]]:
    """The face file: *crop* of the picture, as WebP.

    *flatten* evens out the light the photo was taken in (a board shot in a shop is brighter in
    the middle than at the edges): the cut is divided by a heavy blur of itself and brought back
    to its mean, so laid side by side on a floor the patches do not show as a grid of bright
    squares. A tile's picture is a scan of its design and is kept as it is."""
    import numpy as np
    from PIL import Image, ImageFilter

    with Image.open(io.BytesIO(src)) as im:
        x0, y0, x1, y1 = crop
        if not (0 <= x0 < x1 <= im.width and 0 <= y0 < y1 <= im.height):
            raise ValueError(f"crop {crop} is outside the {im.width}x{im.height} picture")
        face = im.convert("RGB").crop(crop)
    if flatten:
        radius = max(face.size) / 10
        light = np.asarray(face.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32)
        light = light.mean(axis=2, keepdims=True)  # brightness only, the wood keeps its colour
        pixels = np.asarray(face, dtype=np.float32)
        even = pixels * (light.mean() / np.maximum(light, 1.0))
        face = Image.fromarray(np.clip(even, 0, 255).astype(np.uint8))
    out = io.BytesIO()
    face.save(out, "WEBP", quality=88, method=6)
    return out.getvalue(), face.size


def _size(v: dict, w: str, h: str) -> str:
    return f"{v[w]}x{v[h]}" if w in v else "-"


async def main(apply: bool) -> None:
    from sqlalchemy import select, update

    from app.config import settings
    from app.database import engine
    from app.models.material import Material

    data = json.loads(DATA.read_text(encoding="utf-8"))
    media_root = Path(settings.MEDIA_ROOT)
    async with engine.begin() as c:
        result = await c.execute(
            select(Material.id, Material.name_uz, Material.image_url, Material.texture_key, Material.uploaded_by,
                   Material.tile_w_mm, Material.tile_h_mm, Material.surface, Material.face_w_mm, Material.face_h_mm)
            .where(Material.category.in_(("plitka", "parket", "laminat")))
        )
        rows = {
            str(r.id): Row(r.name_uz, r.image_url, r.texture_key, r.uploaded_by is not None,
                           r.tile_w_mm, r.tile_h_mm, r.surface, r.face_w_mm, r.face_h_mm)
            for r in result.all()
        }
        changes, skips = plan(data, rows)
        listed = {x["id"] for part in ("faces", "sizes", "no_face") for x in data.get(part, [])}

        print("| # | mahsulot | id | yuza fayli (px) | kafel mm | surface | yuza maydoni mm |")
        print("|---|---|---|---|---|---|---|")
        failed: list[Skip] = []
        cut: list[tuple[Change, bytes]] = []
        for ch in changes:
            if ch.crop is None:
                cut.append((ch, b""))
                v = ch.values
                print(f"| {len(cut)} | {ch.name} | {ch.id[:8]} | yuzasiz (rasm surat emas) | "
                      f"{_size(v, 'tile_w_mm', 'tile_h_mm')} | - | - |")
                continue
            src = media_root / ch.image_url.removeprefix(MEDIA_PREFIX)
            try:
                face, size = cut_face(src.read_bytes(), ch.crop, flatten="face_w_mm" in ch.values)
            except (OSError, ValueError) as exc:
                failed.append(Skip(ch.id, ch.name, f"picture: {exc}"))
                continue
            cut.append((ch, face))
            v = ch.values
            print(f"| {len(cut)} | {ch.name} | {ch.id[:8]} | {size[0]}x{size[1]} | {_size(v, 'tile_w_mm', 'tile_h_mm')} "
                  f"| {v.get('surface', '-')} | {_size(v, 'face_w_mm', 'face_h_mm')} |")
        if apply and failed:
            raise SystemExit(f"{len(failed)} picture(s) could not be cut: nothing written")
        if apply:
            for ch, face in cut:
                if ch.crop is None:
                    await c.execute(update(Material).where(Material.id == ch.id).values(ch.values))
                    continue
                dest = media_root / ch.texture_key
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(face)
                await c.execute(update(Material).where(Material.id == ch.id).values(ch.values))

        print()
        print("| mahsulot | id | sabab |")
        print("|---|---|---|")
        for sk in failed + skips:
            print(f"| {sk.name} | {sk.id[:8]} | {sk.reason} |")
        for mid, row in sorted(rows.items(), key=lambda kv: kv[1].name):
            if mid not in listed and not row.from_shop:
                print(f"| {row.name} | {mid[:8]} | ro'yxatda yo'q (ko'rib chiqilmagan) |")

        print(f"\n{len(cut)} row(s) {'written' if apply else 'to write (dry run, nothing written)'}, "
              f"{len(failed) + len(skips)} left without a face (some of them listed under sizes too)")
        if not apply:
            await c.rollback()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="write the face files and rows (default: dry run)")
    asyncio.run(main(parser.parse_args().apply))
