"""Cut the thin plain frame off the wallpaper pictures already stored (one-off backfill).

New uploads lose such a frame when they are stored (app.services.wallpaper_frame, through
app.services.wallpaper_optimize). The library already holds pictures with one: tiled on the wall,
the frame came back as a line every roll width (prod 2026-12-13: «Bryant oltin to'r naqsh»,
«York oboyi», «Oboy 35», «Oboy 19», «Yumshoq arkalar»).

A DRY RUN IS THE DEFAULT: it lists every picture that has a frame, how many pixels would go from
each side and the size after, and writes nothing. Only ``--apply`` writes, and only after the owner
has approved the dry run (prod data).

    cd /opt/andoza_ai
    docker compose -f docker-compose.prod.yml run --rm --no-deps api python scripts/wallpaper_frames.py           # dry run
    docker compose -f docker-compose.prod.yml run --rm --no-deps api python scripts/wallpaper_frames.py --apply   # writes

Rooms keep the picture's URL in their saved design, so the file is rewritten IN PLACE under the
same key. The untouched picture is copied first to ``wallpapers/pre-frame/…``, which also marks it
done: a second run skips it. No database row is changed. Only approved ``oboy`` pictures stored
here are looked at (not seller originals, backups, or absolute URLs).
"""
from __future__ import annotations

import argparse
import asyncio
import io
from dataclasses import dataclass
from typing import Awaitable, Callable

BACKUP_FOLDER = "wallpapers/pre-frame"


@dataclass(frozen=True)
class FramePlan:
    key: str
    name: str
    size: tuple[int, int]
    box: tuple[int, int, int, int] | None  # None: no frame
    note: str = ""

    def cut(self) -> str:
        """Pixels off each side, as the dry run prints them."""
        if not self.box:
            return ""
        w, h = self.size
        l, t, r, b = self.box
        return f"chap {l}, o'ng {w - r}, tepa {t}, past {h - b} px -> {r - l}x{b - t}"


def backup_key_for(key: str) -> str:
    rest = key[len("wallpapers/"):] if key.startswith("wallpapers/") else key
    return f"{BACKUP_FOLDER}/{rest}"


def plan_picture(key: str, name: str, data: bytes) -> FramePlan:
    from PIL import Image, ImageOps

    from app.services.wallpaper_frame import frame_box

    try:
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(data)))
    except Exception as exc:  # noqa: BLE001 — an unreadable file is reported, not fatal
        return FramePlan(key, name, (0, 0), None, f"o'qib bo'lmadi ({exc})")
    return FramePlan(key, name, im.size, frame_box(im))


def cropped_bytes(data: bytes, box: tuple[int, int, int, int]) -> tuple[bytes, str]:
    """The picture without its frame, in its own format (JPEG/WebP/PNG)."""
    from PIL import Image, ImageOps

    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data)))
    fmt = (im.format or "JPEG").upper()
    out = im.crop(box)
    buf = io.BytesIO()
    if fmt == "PNG":
        out.save(buf, "PNG", optimize=True)
        return buf.getvalue(), "image/png"
    if fmt == "WEBP":
        out.save(buf, "WEBP", quality=90, method=4)
        return buf.getvalue(), "image/webp"
    out.convert("RGB").save(buf, "JPEG", quality=90, optimize=True, progressive=True)
    return buf.getvalue(), "image/jpeg"


async def apply_picture(
    plan: FramePlan,
    original: bytes,
    upload: Callable[..., Awaitable[str]],
    original_type: str,
) -> None:
    """Back the original up, then write the cut copy over it (a crash in between leaves the
    original in place and a backup that makes the next run skip it)."""
    assert plan.box is not None
    data, content_type = cropped_bytes(original, plan.box)
    await upload(original, backup_key_for(plan.key), content_type=original_type)
    await upload(data, plan.key, content_type=content_type)


async def _rows() -> list[tuple[str, str, str]]:
    from sqlalchemy import select

    from app.database import engine
    from app.models.wallpaper import Wallpaper

    async with engine.connect() as c:
        rows = (await c.execute(
            select(Wallpaper.storage_key, Wallpaper.name, Wallpaper.content_type)
            .where(Wallpaper.kind == "oboy", Wallpaper.status == "approved")
            .order_by(Wallpaper.created_at)
        )).all()
    return [(k, n, t) for (k, n, t) in rows if k and not k.startswith("http")]


async def _exists(key: str) -> bool:
    from app.core import storage

    try:
        await storage.download_file(key)
    except Exception:  # noqa: BLE001
        return False
    return True


async def main(argv: list[str] | None = None) -> None:
    from app.core import storage

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--apply", action="store_true", help="write (without it: a dry run)")
    args = ap.parse_args(argv)
    print("REJIM: " + ("--apply (yoziladi)" if args.apply else "dry-run (hech narsa yozilmaydi)"))

    rows = await _rows()
    found = 0
    for key, name, content_type in rows:
        if key.startswith((BACKUP_FOLDER + "/", "wallpapers/originals/")):
            continue
        if await _exists(backup_key_for(key)):
            print(f"  {name}  {key}  allaqachon kesilgan")
            continue
        try:
            data = await storage.download_file(key)
        except Exception as exc:  # noqa: BLE001
            print(f"  {name}  {key}  ? ({exc})")
            continue
        plan = await asyncio.to_thread(plan_picture, key, name, data)
        if plan.note:
            print(f"  {name}  {key}  {plan.note}")
            continue
        if plan.box is None:
            continue
        found += 1
        line = f"  {name}  {key}  {plan.size[0]}x{plan.size[1]}: {plan.cut()}"
        if args.apply:
            try:
                await apply_picture(plan, data, storage.upload_file, content_type)
                line += "  yozildi"
            except Exception as exc:  # noqa: BLE001 — one bad file must not stop the rest
                line += f"  XATO: {exc}"
        print(line)
    print(f"jami: {len(rows)} ta oboy ko'rildi, {found} tasida ramka bor")


if __name__ == "__main__":
    asyncio.run(main())
