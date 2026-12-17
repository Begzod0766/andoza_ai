"""Switch «Fotoni tekislash» on for one wallpaper already in the library (one-off, by id).

New uploads get the switch on the wallpaper card (admin or the shop). This is for a wallpaper whose
owner has agreed, from the server, e.g. «Asl oboy» (prod 2026-12-17: its photo's light bands made
the wall look quilted).

A DRY RUN IS THE DEFAULT: it evens the picture out in memory, measures how strongly it bands before
and after, names the backup key, and writes nothing. ``--apply`` writes, through the same switch the
card uses (app.services.wallpaper_photo.set_flattened): the picture as it is goes to
``wallpapers/pre-flatten/…`` first, then the evened-out one replaces it under the same key (rooms
keep that URL), and the row gets ``flattened`` and a new ``image_rev``. Prod data: only after the
owner has approved the dry run. ``--off`` puts the backup back.

    cd /opt/andoza_ai
    docker compose -f docker-compose.prod.yml run --rm --no-deps api python scripts/wallpaper_flatten.py --id <uuid>            # dry run
    docker compose -f docker-compose.prod.yml run --rm --no-deps api python scripts/wallpaper_flatten.py --id <uuid> --apply    # writes

``--preview PATH`` (dry run too) saves the evened-out picture to a local file to look at.
"""
from __future__ import annotations

import argparse
import asyncio
import io
import sys
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np  # noqa: E402

from app.services.wallpaper_photo import (  # noqa: E402
    FlattenUnavailable,
    _key,
    backup_key_for,
    flattened_bytes,
    set_flattened,
)


def band_strength(data: bytes) -> float:
    """How strongly a picture bands, in % of its mean: the spread of its row and column light.

    Rows (and columns) are averaged, then smoothed over 1/40 of the side so the print's own
    strokes drop out; what is left is the light that comes back as a line every repeat.
    """
    from PIL import Image

    im = Image.open(io.BytesIO(data)).convert("L")
    y = np.asarray(im, dtype=np.float64)
    worst = 0.0
    for prof in (y.mean(axis=1), y.mean(axis=0)):
        n = max(3, len(prof) // 40) | 1
        sm = np.convolve(np.pad(prof, n // 2, mode="edge"), np.ones(n) / n, mode="valid")
        worst = max(worst, float(np.ptp(sm) / max(sm.mean(), 1.0) * 100))
    return worst


async def _load(wallpaper_id: uuid.UUID):
    from sqlalchemy import select

    from app.database import AsyncSessionLocal
    from app.models.wallpaper import Wallpaper

    async with AsyncSessionLocal() as db:
        return (await db.execute(select(Wallpaper).where(Wallpaper.id == wallpaper_id))).scalar_one_or_none()


async def _save(w) -> None:
    from sqlalchemy import update

    from app.database import AsyncSessionLocal
    from app.models.wallpaper import Wallpaper

    async with AsyncSessionLocal() as db:
        await db.execute(
            update(Wallpaper).where(Wallpaper.id == w.id).values(flattened=w.flattened, image_rev=w.image_rev)
        )
        await db.commit()


async def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--id", required=True, type=uuid.UUID, help="Wallpaper.id")
    ap.add_argument("--apply", action="store_true", help="write (without it: a dry run)")
    ap.add_argument("--off", action="store_true", help="switch it off: put the backup back")
    ap.add_argument("--preview", type=Path, help="dry run: save the evened-out picture here")
    args = ap.parse_args(argv)
    on = not args.off
    print("REJIM: " + ("--apply (yoziladi)" if args.apply else "dry-run (hech narsa yozilmaydi)"))

    w = await _load(args.id)
    if w is None:
        print(f"oboy topilmadi: {args.id}")
        return
    print(f"oboy: {w.name}  ({w.id}), kind={w.kind}, status={w.status}")
    if bool(w.flattened) == on:
        print("allaqachon " + ("tekislangan" if on else "asl holida") + ": hech narsa qilinmaydi")
        return
    try:
        key = _key(w)
    except FlattenUnavailable as exc:
        print(f"bu rasmni tekislab bo'lmaydi: {exc}")
        return
    print(f"kalit: {key}")
    print(f"zaxira: {backup_key_for(key)}")

    if on:
        from app.services import wallpaper_photo

        data = await wallpaper_photo.download_file(key)
        try:
            flat = await flattened_bytes(data)
        except FlattenUnavailable as exc:
            print(f"bu rasmni tekislab bo'lmaydi: {exc}")
            return
        print(f"hajm: {len(data)} -> {len(flat)} bayt")
        print(f"yorug'lik tasmalari: {band_strength(data):.1f} % -> {band_strength(flat):.1f} %")
        if args.preview:
            args.preview.write_bytes(flat)
            print(f"ko'rib chiqish uchun: {args.preview}")

    if not args.apply:
        print("yozilmadi (dry-run). Yozish uchun: --apply")
        return
    try:
        await set_flattened(w, on)
    except FlattenUnavailable as exc:
        print(f"XATO: {exc}")
        return
    await _save(w)
    print(f"yozildi: flattened={w.flattened}, image_rev={w.image_rev}")


if __name__ == "__main__":
    asyncio.run(main())
