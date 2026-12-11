"""Make the heavy media the studio already serves light (one-off backfill).

Mobile measure 2026-12-10: a furnished room's first open took 18 s, mostly an uploaded
2.9 MB wallpaper PNG and a 1.57 MB furniture GLB with no compressed copy. New uploads are
optimized when they are stored (app.services.wallpaper_optimize, the .opt.glb queue);
this script does the same for what is already there.

A DRY RUN IS THE DEFAULT: it lists every file it would change, with its size now and after,
and writes nothing. Only ``--apply`` writes.

Long job: deploys recreate the api container, so run it in a container of its own, with the
report on the host (never ``docker exec`` into api):

    cd /opt/andoza_ai && mkdir -p /root/optimize-media
    docker compose -f docker-compose.prod.yml run --rm --no-deps -v /root/optimize-media:/out \\
        api python scripts/optimize_media.py --report /out/dry-run.txt
    # after the owner has read the dry run:
    docker compose -f docker-compose.prod.yml run -d --no-deps --name optimize-media \\
        -v /root/optimize-media:/out api python scripts/optimize_media.py --apply --report /out/apply.txt

Wallpapers: rooms keep the image's URL in their saved design, so the file is rewritten IN
PLACE under the same key (a ``.png`` key may then hold JPEG bytes; browsers and three.js go by
the bytes, not the name). The untouched original is copied first to
``wallpapers/pre-optimize/…``, which also marks the file as done: a second run skips it, so
it is safe to run again after a partial run. No database row is changed for a wallpaper.

Models: the same as scripts/optimize_models.py (each model with no ``.opt.glb`` copy gets one
and its row records it; originals are never touched).
"""
from __future__ import annotations

import argparse
import asyncio
import importlib.util
import io
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Awaitable, Callable

BACKUP_FOLDER = "wallpapers/pre-optimize"


@dataclass(frozen=True)
class WallpaperPlan:
    key: str
    before: int
    after: int | None  # None: left as it is
    note: str = ""
    data: bytes | None = None
    content_type: str = ""


def backup_key_for(key: str) -> str:
    """Where the untouched original of *key* is kept."""
    rest = key[len("wallpapers/"):] if key.startswith("wallpapers/") else key
    return f"{BACKUP_FOLDER}/{rest}"


def wallpaper_candidates(keys: list[str | None]) -> tuple[list[str], list[str]]:
    """``(stored here, skipped)``: unique keys under our storage, apart from the backups and
    seller originals (never drawn), and the absolute URLs we cannot rewrite."""
    todo: list[str] = []
    skipped: list[str] = []
    for key in dict.fromkeys(k for k in keys if k):
        if key.startswith("http"):
            skipped.append(key)
        elif key.startswith((BACKUP_FOLDER + "/", "wallpapers/originals/")):
            continue
        else:
            todo.append(key)
    return todo, skipped


async def plan_wallpaper(
    key: str,
    download: Callable[[str], Awaitable[bytes]],
    exists: Callable[[str], Awaitable[bool]],
) -> WallpaperPlan:
    from app.services.wallpaper_optimize import optimize_wallpaper

    if await exists(backup_key_for(key)):
        return WallpaperPlan(key, 0, None, "already done")
    try:
        data = await download(key)
    except Exception as exc:  # noqa: BLE001 — a missing file is reported, not fatal
        return WallpaperPlan(key, 0, None, f"? ({exc})")
    out = await asyncio.to_thread(optimize_wallpaper, data)
    if out is None:
        return WallpaperPlan(key, len(data), None, "already light")
    return WallpaperPlan(key, len(data), len(out.data), out.content_type, out.data, out.content_type)


async def apply_wallpaper(
    plan: WallpaperPlan,
    original: bytes,
    upload: Callable[..., Awaitable[str]],
) -> None:
    """Back the original up, then write the light copy over it (in that order: a crash in
    between leaves the original in place and a backup that makes the next run skip it, never
    a lost original)."""
    assert plan.data is not None
    await upload(original, backup_key_for(plan.key), content_type=_type_of(original))
    await upload(plan.data, plan.key, content_type=plan.content_type)


def _type_of(data: bytes) -> str:
    from PIL import Image

    try:
        fmt = (Image.open(io.BytesIO(data)).format or "").lower()
    except Exception:  # noqa: BLE001
        return "application/octet-stream"
    return {"jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif"}.get(
        fmt, f"image/{fmt}" if fmt else "application/octet-stream"
    )


def _kb(n: int) -> str:
    return f"{n // 1024} KB"


def _models_module():
    spec = importlib.util.spec_from_file_location("optimize_models", Path(__file__).with_name("optimize_models.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


async def _exists(key: str) -> bool:
    from app.core import storage

    try:
        await storage.download_file(key)
    except Exception:  # noqa: BLE001 — not there (or unreadable): not backed up
        return False
    return True


async def _wallpaper_keys() -> list[str | None]:
    from sqlalchemy import select

    from app.database import engine
    from app.models.wallpaper import Wallpaper

    async with engine.connect() as c:
        return [k for (k,) in (await c.execute(select(Wallpaper.storage_key))).all()]


async def run_wallpapers(apply: bool, limit: int | None, out: Callable[[str], None]) -> tuple[int, int]:
    from app.core import storage

    todo, skipped = wallpaper_candidates(await _wallpaper_keys())
    out(f"oboylar: {len(todo)} ta fayl ko'riladi, {len(skipped)} tasi tashqi URL (o'tkazib yuborildi)")
    before = after = changed = 0
    for key in todo:
        if limit is not None and changed >= limit:
            break
        plan = await plan_wallpaper(key, storage.download_file, _exists)
        if plan.after is None:
            out(f"  {key}  {_kb(plan.before) if plan.before else ''}  {plan.note}")
            continue
        changed += 1
        before += plan.before
        after += plan.after
        line = f"  {key}  {_kb(plan.before)} -> {_kb(plan.after)}  {plan.note}"
        if apply:
            try:
                await apply_wallpaper(plan, await storage.download_file(key), storage.upload_file)
                line += "  yozildi"
            except Exception as exc:  # noqa: BLE001 — one bad file must not stop the rest
                line += f"  XATO: {exc}"
        out(line)
    out(f"oboylar jami: {changed} ta, {_kb(before)} -> {_kb(after)}")
    return before, after


async def run_models(apply: bool, limit: int | None, out: Callable[[str], None]) -> None:
    from app.core import storage

    models = _models_module()
    furniture, users = await models.load_rows()
    todo = models.pick_candidates(furniture, users, None)
    if limit is not None:
        todo = todo[:limit]
    out(f"modellar: {len(todo)} tasida .opt.glb yo'q")
    if not apply:
        total = 0
        for kind, mid, key in todo:
            try:
                size = len(await storage.download_file(key))
                total += size
                out(f"  {kind:10} {mid}  {key}  {_kb(size)} -> ? (gltf-transform)")
            except Exception as exc:  # noqa: BLE001
                out(f"  {kind:10} {mid}  {key}  ? ({exc})")
        out(f"modellar jami: {_kb(total)} (siqilgandan keyingisi --apply da)")
        return
    from app.tasks import media

    before = after = 0
    for kind, mid, key in todo:
        try:
            result = await media._optimize_model(kind, mid)
        except Exception as exc:  # noqa: BLE001
            result = {"status": f"error: {exc}"}
        if result.get("status") == "ok":
            before += result["before"]
            after += result["after"]
            out(f"  {kind:10} {mid}  {_kb(result['before'])} -> {_kb(result['after'])}  ok")
        else:
            out(f"  {kind:10} {mid}  {key}  {result.get('status')}")
    out(f"modellar jami siqilganlar: {_kb(before)} -> {_kb(after)}")


async def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--apply", action="store_true", help="write (without it: a dry run)")
    ap.add_argument("--only", choices=("wallpapers", "models"))
    ap.add_argument("--limit", type=int, help="at most N files of each kind")
    ap.add_argument("--report", help="also write every line to this file")
    args = ap.parse_args(argv)

    report = open(args.report, "a", encoding="utf-8") if args.report else None  # noqa: SIM115

    def out(line: str) -> None:
        print(line, flush=True)
        if report:
            report.write(line + "\n")
            report.flush()

    out("REJIM: " + ("--apply (yoziladi)" if args.apply else "dry-run (hech narsa yozilmaydi)"))
    try:
        if args.only in (None, "wallpapers"):
            await run_wallpapers(args.apply, args.limit, out)
        if args.only in (None, "models"):
            await run_models(args.apply, args.limit, out)
    finally:
        if report:
            report.close()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
