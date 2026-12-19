"""The «Fotoni tekislash» switch on one wallpaper: write the evened-out photo, or put it back.

Rooms keep a wallpaper's picture URL in their saved design, so the picture is rewritten IN PLACE
under its own key. Before the first write the picture as it is goes to ``wallpapers/pre-flatten/…``
(also where switching off restores from): a crash in between leaves the old picture in place and a
backup to restore. The backup is only ever written while the switch is off, so it is never a
flattened copy.

/media is served ``Cache-Control: immutable`` for a year, so a browser holding the old bytes would
never ask again. Every rewrite bumps ``Wallpaper.image_rev``, and the library hands the picture out
as ``…?v=<rev>`` (``served_url``): the next pick of the wallpaper is fresh. A room saved earlier
keeps its plain URL; a phone that already cached that URL shows the old picture until its cache
lets it go.
"""
from __future__ import annotations

from starlette.concurrency import run_in_threadpool

from app.core.storage import download_file, storage_key_from, upload_file
from app.models.wallpaper import Wallpaper
from app.services.wallpaper_optimize import optimize_wallpaper

BACKUP_FOLDER = "wallpapers/pre-flatten"


class FlattenUnavailable(Exception):
    """This picture cannot be evened out (not stored here, or not readable)."""


def backup_key_for(key: str) -> str:
    rest = key[len("wallpapers/"):] if key.startswith("wallpapers/") else key
    return f"{BACKUP_FOLDER}/{rest}"


def served_url(url: str, rev: int | None) -> str:
    """The picture's public URL, marked with its revision once it has been rewritten."""
    if not rev:
        return url
    return f"{url}{'&' if '?' in url else '?'}v={rev}"


def _key(w: Wallpaper) -> str:
    key = storage_key_from(w.storage_key or "")
    if not key or key.startswith(("http://", "https://")):
        raise FlattenUnavailable("picture is not stored here")
    return key


async def flattened_bytes(data: bytes) -> bytes:
    out = await run_in_threadpool(lambda: optimize_wallpaper(data, flatten=True))
    if out is None:
        raise FlattenUnavailable("picture cannot be read")
    return out.data


async def set_flattened(w: Wallpaper, on: bool) -> None:
    """Switch «Fotoni tekislash» on or off for *w*: storage first, then the row (caller flushes)."""
    if bool(w.flattened) == on:
        return
    key = _key(w)
    if on:
        original = await download_file(key)
        await write_flattened(w, original, await flattened_bytes(original))
        return
    original = await download_file(backup_key_for(key))
    await upload_file(original, key, content_type=w.content_type)
    w.flattened = False
    w.image_rev = (w.image_rev or 0) + 1


async def write_flattened(w: Wallpaper, original: bytes, flat: bytes) -> None:
    """Switch on with both pictures in hand (*original* as stored now, *flat* its evened-out
    copy): the backup first, then the picture in place (caller flushes). The automatic pass on a
    new upload (app.tasks.wallpaper_flatten) has measured both already."""
    key = _key(w)
    await upload_file(original, backup_key_for(key), content_type=w.content_type)
    await upload_file(flat, key, content_type="image/jpeg")
    w.flattened = True
    w.image_rev = (w.image_rev or 0) + 1
