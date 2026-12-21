"""The server's brightness suggestion for approved wallpapers uploaded before it existed (one-off).

PR #607 (spec 2026-12-20-wallpaper-auto-brightness, migration 078) suggests a brightness for every
new photo and applies it; #609 leaves dark photos alone. The oboys approved before that still have
``brightness_auto`` NULL and show at 1.0, so some white papers read grey in the Studio.

For each approved oboy this measures the suggestion on the picture's base, the same way the seller
card does (app.services.wallpaper_photo.base_auto: ``current_base`` → ``auto_brightness``), and:

* untouched rows (brightness 1.0 and not set by the shop) or rows already following the suggestion
  (``brightness_is_auto``): ``brightness_auto`` is written, ``brightness_is_auto`` becomes true and
  the suggestion is applied through ``set_brightness`` (the picture is rewritten from its base, the
  base kept at ``wallpapers/pre-tone/…``, ``image_rev`` bumped so ``?v=`` refreshes the caches). A
  suggestion of 1.0 writes no picture.
* rows the shop set by hand (brightness not 1, not auto, e.g. «home» 0.85): only ``brightness_auto``
  is written; the picture, ``brightness`` and ``brightness_is_auto`` stay as the shop left them.

A DRY RUN IS THE DEFAULT: it prints one line per row (id, name, p95, brightness now → next,
what would be written) and writes nothing. ``--apply`` writes. ``--ids`` limits the run. Running it
again finds nothing left to change. Everything goes to stdout, so ``| tee FILE`` keeps a copy.

    cd /opt/andoza_ai
    IMAGE_OWNER=begzod0766 IMAGE_TAG=<tag> docker compose -f docker-compose.prod.yml -f docker-compose.images.yml \\
        run --rm --no-deps api python scripts/wallpaper_brightness_backfill.py | tee brightness-dry-run.txt
    ... python scripts/wallpaper_brightness_backfill.py --apply | tee brightness-apply.txt
"""
from __future__ import annotations

import argparse
import asyncio
import sys
import uuid
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from starlette.concurrency import run_in_threadpool  # noqa: E402

from app.services.wallpaper_photo import current_base, measured_auto, set_brightness  # noqa: E402
from app.services.wallpaper_tone import _bright_spots, is_neutral  # noqa: E402


@dataclass
class Plan:
    p95: float | None
    auto: float | None
    apply_auto: bool  # the suggestion becomes the picture's brightness
    note: str

    def next_brightness(self, current: float) -> float:
        return float(self.auto) if self.apply_auto and self.auto is not None else float(current)


def follows_suggestion(w) -> bool:
    """Untouched (1.0, not the shop's choice) or already the suggestion: the suggestion applies."""
    return bool(w.brightness_is_auto) or is_neutral(w.brightness)


async def plan_row(w) -> Plan:
    """What the run would do with *w*. Reads storage, writes nothing."""
    try:
        base = await current_base(w)
    except Exception as exc:  # noqa: BLE001 — external URL, missing file: reported, skipped
        return Plan(None, None, False, f"O'TKAZILDI: rasm o'qilmadi ({type(exc).__name__}: {exc})")
    try:
        p95 = await run_in_threadpool(_bright_spots, base)
    except ValueError:
        p95 = None
    auto = await measured_auto(base)
    if auto is None:
        return Plan(p95, None, False, "O'TKAZILDI: rasm o'qilmadi")
    if follows_suggestion(w):
        return Plan(p95, auto, True, "avto qo'llanadi")
    return Plan(p95, auto, False, "qo'lda qiymat saqlanadi, faqat brightness_auto yoziladi")


def changes(w, plan: Plan) -> bool:
    if plan.auto is None:
        return False
    if w.brightness_auto is None or abs(float(w.brightness_auto) - plan.auto) >= 1e-3:
        return True
    if plan.apply_auto:
        return not w.brightness_is_auto or abs(float(w.brightness) - plan.auto) >= 1e-3
    return False


async def apply_row(w, plan: Plan) -> None:
    """Writes *plan* onto *w*: storage through ``set_brightness`` first, then the row's fields
    (the caller saves them)."""
    if plan.auto is None:
        return
    if plan.apply_auto:
        await set_brightness(w, plan.auto)
        w.brightness_is_auto = True
    w.brightness_auto = plan.auto


def _fmt(v: float | None, digits: int = 2) -> str:
    return "—" if v is None else f"{v:.{digits}f}"


def row_line(w, plan: Plan) -> str:
    now = float(w.brightness)
    nxt = plan.next_brightness(now)
    return (
        f"{w.id}  {w.name[:28]:<28}  p95={_fmt(plan.p95, 0):>4}  auto={_fmt(plan.auto)}  "
        f"brightness {now:.2f} -> {nxt:.2f}  is_auto {bool(w.brightness_is_auto)} -> "
        f"{True if plan.apply_auto else bool(w.brightness_is_auto)}  "
        f"{'' if changes(w, plan) or plan.auto is None else '(o`zgarish yo`q) '}{plan.note}"
    )


async def _load(ids: list[uuid.UUID] | None):
    from sqlalchemy import select

    from app.database import AsyncSessionLocal
    from app.models.wallpaper import Wallpaper

    q = select(Wallpaper).where(Wallpaper.kind == "oboy", Wallpaper.status == "approved")
    if ids:
        q = q.where(Wallpaper.id.in_(ids))
    async with AsyncSessionLocal() as db:
        return list((await db.execute(q.order_by(Wallpaper.name, Wallpaper.id))).scalars().all())


async def _save(w) -> None:
    from sqlalchemy import update

    from app.database import AsyncSessionLocal
    from app.models.wallpaper import Wallpaper

    async with AsyncSessionLocal() as db:
        await db.execute(
            update(Wallpaper).where(Wallpaper.id == w.id).values(
                brightness=w.brightness, brightness_auto=w.brightness_auto,
                brightness_is_auto=w.brightness_is_auto, image_rev=w.image_rev,
            )
        )
        await db.commit()


async def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="the default: print the plan, write nothing")
    mode.add_argument("--apply", action="store_true", help="write")
    ap.add_argument("--ids", nargs="+", type=uuid.UUID, help="only these Wallpaper.id")
    args = ap.parse_args(argv)
    print("REJIM: " + ("--apply (yoziladi)" if args.apply else "dry-run (hech narsa yozilmaydi)"), flush=True)

    rows = await _load(args.ids)
    print(f"approved oboylar: {len(rows)}", flush=True)
    if args.ids:
        missing = set(args.ids) - {w.id for w in rows}
        for m in sorted(missing, key=str):
            print(f"topilmadi (yoki approved oboy emas): {m}")
    written = failed = 0
    for w in rows:
        plan = await plan_row(w)
        print(row_line(w, plan), flush=True)
        if not args.apply or not changes(w, plan):
            continue
        rev = w.image_rev or 0
        try:
            await apply_row(w, plan)
        except Exception as exc:  # noqa: BLE001 — one picture failing does not stop the rest
            failed += 1
            print(f"  XATO: {type(exc).__name__}: {exc} — qator yozilmadi", flush=True)
            continue
        await _save(w)
        written += 1
        print(f"  yozildi: brightness={float(w.brightness):.2f}, brightness_auto={w.brightness_auto:.2f}, "
              f"is_auto={w.brightness_is_auto}, image_rev {rev} -> {w.image_rev}", flush=True)
    if args.apply:
        print(f"yakun: {written} ta yozildi, {failed} ta xato")
    else:
        print("yozilmadi (dry-run). Yozish uchun: --apply")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
