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

The shop's brightness slider (app.services.wallpaper_tone, spec 2026-12-19) sits after the switch:
upload → (evened out?) → (brightness?) → the picture. While ``brightness`` is not 1 the picture
without it (the *base*) is kept at ``wallpapers/pre-tone/…``; every change starts from that base, so
neither step ever stacks on the other, in any order.

The server's suggestion for that slider (``auto_brightness``, spec 2026-12-20) is measured on the
base: ``measured_auto`` for a picture in hand, ``suggest_brightness`` for a photo the form has not
stored yet (evened out first when the automatic pass would even it out, so the suggestion is the one
the stored oboy ends up with).
"""
from __future__ import annotations

from starlette.concurrency import run_in_threadpool

from app.core.storage import download_file, storage_key_from, upload_file
from app.models.wallpaper import Wallpaper
from app.services.wallpaper_optimize import optimize_wallpaper
from app.services.wallpaper_bands import Verdict, auto_flatten_verdict
from app.services.wallpaper_tone import apply_brightness, auto_brightness, is_neutral

BACKUP_FOLDER = "wallpapers/pre-flatten"
TONE_BASE_FOLDER = "wallpapers/pre-tone"


class FlattenUnavailable(Exception):
    """This picture cannot be evened out (not stored here, or not readable)."""


def backup_key_for(key: str) -> str:
    rest = key[len("wallpapers/"):] if key.startswith("wallpapers/") else key
    return f"{BACKUP_FOLDER}/{rest}"


def tone_base_key_for(key: str) -> str:
    rest = key[len("wallpapers/"):] if key.startswith("wallpapers/") else key
    return f"{TONE_BASE_FOLDER}/{rest}"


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


async def current_base(w: Wallpaper) -> bytes:
    """The picture before the brightness step (as uploaded, or evened out)."""
    key = _key(w)
    return await download_file(key if is_neutral(w.brightness) else tone_base_key_for(key))


async def _write_picture(w: Wallpaper, base: bytes, content_type: str) -> None:
    """Store *base* as the picture before the brightness step, and the picture itself under its own
    key: the base as it is, or (brightness not 1) the base first, then its brightened copy."""
    key = _key(w)
    if is_neutral(w.brightness):
        await upload_file(base, key, content_type=content_type)
        return
    toned = await run_in_threadpool(apply_brightness, base, float(w.brightness))
    if toned is None:
        raise FlattenUnavailable("picture cannot be read")
    await upload_file(base, tone_base_key_for(key), content_type=content_type)
    await upload_file(toned.data, key, content_type=toned.content_type)


async def set_flattened(w: Wallpaper, on: bool) -> None:
    """Switch «Fotoni tekislash» on or off for *w*: storage first, then the row (caller flushes)."""
    if bool(w.flattened) == on:
        return
    key = _key(w)
    if on:
        original = await current_base(w)
        await write_flattened(w, original, await flattened_bytes(original))
        return
    original = await download_file(backup_key_for(key))
    await _write_picture(w, original, w.content_type)
    w.flattened = False
    w.image_rev = (w.image_rev or 0) + 1


async def write_flattened(w: Wallpaper, original: bytes, flat: bytes) -> None:
    """Switch on with both pictures in hand (*original* the base as stored now — see
    ``current_base`` —, *flat* its evened-out copy): the backup first, then the picture in place
    (caller flushes). The automatic pass on a new upload (app.tasks.wallpaper_flatten) has measured
    both already."""
    key = _key(w)
    await upload_file(original, backup_key_for(key), content_type=w.content_type)
    await _write_picture(w, flat, "image/jpeg")
    w.flattened = True
    w.image_rev = (w.image_rev or 0) + 1


async def set_brightness(w: Wallpaper, b: float) -> None:
    """The shop's brightness for *w* (0.6–1.8, checked by the caller), always from the base:
    storage first, then the row (caller flushes). The same value writes nothing."""
    old = None if is_neutral(w.brightness) else float(w.brightness)
    new = None if is_neutral(b) else float(b)
    if old == new or (old is not None and new is not None and abs(old - new) < 1e-3):
        return
    base = await current_base(w)
    previous = w.brightness
    w.brightness = 1.0 if new is None else new
    try:
        await _write_picture(w, base, w.content_type)
    except Exception:
        w.brightness = previous
        raise
    w.image_rev = (w.image_rev or 0) + 1


async def measured_auto(data: bytes) -> float | None:
    """The suggested brightness for *data*, or None when it cannot be read."""
    try:
        return await run_in_threadpool(auto_brightness, data)
    except ValueError:
        return None


async def base_auto(w: Wallpaper) -> float | None:
    """The suggestion for *w*'s base as stored now (after the switch, before the slider); None when
    it is not stored here or cannot be read."""
    try:
        return await measured_auto(await current_base(w))
    except Exception:  # noqa: BLE001 — storage down, external URL: no suggestion, nothing breaks
        return None


async def auto_flatten_decision(original: bytes, *, ai_pattern: str | None = None) -> tuple[Verdict, bytes | None]:
    """The automatic pass's one decision for *original* (the base as it will be stored): the
    verdict, and the evened-out copy when it says flatten (else None). The background pass
    (app.tasks.wallpaper_flatten) and the form's preview (``suggest_brightness``) both ask this, with
    the same ``ai_pattern``, so they cannot disagree (review 2026-12-21, 02)."""
    verdict = await run_in_threadpool(lambda: auto_flatten_verdict(original, None, ai_pattern=ai_pattern))
    if not verdict.flatten:
        return verdict, None
    flat = await flattened_bytes(original)
    verdict = await run_in_threadpool(lambda: auto_flatten_verdict(original, flat, ai_pattern=ai_pattern))
    return verdict, (flat if verdict.flatten else None)


async def suggest_brightness(data: bytes, flattened: bool | None = None, *, ai_pattern: str | None = None) -> float:
    """The suggestion for a photo about to be uploaded: measured on its evened-out copy when
    *flattened* is true, or when it is None (the automatic pass decides) and that pass would even it
    out (``auto_flatten_decision``, with the row's *ai_pattern* on an edit). Raises
    FlattenUnavailable when the photo cannot be read."""
    picture = data
    try:
        if flattened:
            picture = await flattened_bytes(data)
        elif flattened is None:
            _, flat = await auto_flatten_decision(data, ai_pattern=ai_pattern)
            picture = flat if flat is not None else data
    except FlattenUnavailable:
        raise
    except Exception:  # noqa: BLE001 — the measurement could not read it: try the photo itself
        picture = data
    value = await measured_auto(picture)
    if value is None:
        raise FlattenUnavailable("picture cannot be read")
    return value
