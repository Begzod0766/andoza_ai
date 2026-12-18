"""Drawing the AI design's inspiration pictures (spec 2026-12-18 «AI o'zi chizgan ilhom»).

Two providers, both on keys the deployment already has: an OpenAI image model (``gpt-image-*``) on
OPENAI_API_KEY, or a Gemini one (``gemini-*-image``, ``imagen-*``) on GEMINI_API_KEY. Which one is
``settings.AI_IMAGE_MODEL``. The picture comes back as a JPEG of at most 1024 px on its long side,
ready for the studio's card and for the image-design pipeline.

Every call is paid. A refusal by the provider's safety filter is ``ImageRefused`` (that card fails,
the others go on); anything else that goes wrong is ``ImageGenError``. The key is sent in a header,
never in a URL, and never logged.
"""
from __future__ import annotations

import asyncio
import base64
import io
import time

import httpx
import structlog
from openai import APIError, AsyncOpenAI, BadRequestError
from PIL import Image

from app.config import settings
from app.services.llm import OPENAI_DEFAULT_BASE_URL

log = structlog.get_logger(__name__)

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
_LONG_SIDE = 1024
_TIMEOUT = 90.0
NO_TEXT = (
    "Photorealistic interior photograph, eye-level wide shot, natural light. "
    "No text, no letters, no words, no logos, no watermark, no people, no faces."
)
_ROOM_EN = {
    "yotoqxona": "bedroom", "mehmonxona": "living room", "oshxona": "kitchen", "hammom": "bathroom",
    "bolalar": "children's room", "kabinet": "study", "balkon": "enclosed balcony", "dahliz": "hallway",
    "ofis": "office", "sinf": "classroom",
}


class ImageRefused(Exception):
    """The provider would not draw this prompt (its safety filter), or sent no picture."""


class ImageGenError(Exception):
    """The provider failed: down, timed out, bad key, unknown model."""


def provider_of(model: str) -> str:
    return "gemini" if model.startswith(("gemini", "imagen")) else "openai"


def image_key_set(model: str | None = None) -> bool:
    """Whether the key the image model needs is configured."""
    model = model or settings.AI_IMAGE_MODEL
    return bool(settings.GEMINI_API_KEY if provider_of(model) == "gemini" else settings.OPENAI_API_KEY)


def inspiration_prompt(image_prompt: str, room: dict) -> str:
    """The concept's English description, the room it is for and the clause that keeps text, logos and
    people out of the picture."""
    room_type = _ROOM_EN.get(room.get("room_type") or "", "room")
    size = (
        f"The {room_type} is about {float(room.get('width') or 4):.1f} by {float(room.get('depth') or 3):.1f} metres, "
        f"ceiling {float(room.get('ceiling_h') or 2.7):.1f} m."
    )
    return f"{image_prompt.strip()} {size} {NO_TEXT}"


def _to_jpeg(data: bytes) -> bytes:
    img = Image.open(io.BytesIO(data))
    img = img.convert("RGB")
    img.thumbnail((_LONG_SIDE, _LONG_SIDE))
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=86)
    return out.getvalue()


def _openai_client() -> AsyncOpenAI:
    return AsyncOpenAI(
        api_key=settings.OPENAI_API_KEY, base_url=OPENAI_DEFAULT_BASE_URL, timeout=_TIMEOUT, max_retries=1,
    )


async def _openai(prompt: str, model: str, quality: str, meta: dict) -> bytes:
    client = _openai_client()
    try:
        resp = await client.images.generate(model=model, prompt=prompt, size="1536x1024", quality=quality, n=1)
    except BadRequestError as exc:
        code = getattr(exc, "code", None) or ""
        if "moderation" in str(code) or "safety" in str(exc).lower() or "moderation" in str(exc).lower():
            raise ImageRefused(str(code) or "moderation") from exc
        raise ImageGenError(f"openai 400 {code}") from exc
    except APIError as exc:
        raise ImageGenError(f"openai {getattr(exc, 'status_code', '')}") from exc
    except (httpx.HTTPError, asyncio.TimeoutError) as exc:
        raise ImageGenError(type(exc).__name__) from exc
    usage = getattr(resp, "usage", None)
    if usage is not None:
        meta["input_tokens"] = getattr(usage, "input_tokens", None)
        meta["output_tokens"] = getattr(usage, "output_tokens", None)
    data = resp.data[0] if resp.data else None
    if data is None or not getattr(data, "b64_json", None):
        raise ImageRefused("no image")
    return base64.b64decode(data.b64_json)


async def _gemini(prompt: str, model: str) -> bytes:
    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "4:3"}},
    }
    headers = {"x-goog-api-key": settings.GEMINI_API_KEY, "Content-Type": "application/json"}
    last: Exception | None = None
    async with httpx.AsyncClient(timeout=_TIMEOUT) as http:
        for attempt in range(2):
            try:
                resp = await http.post(GEMINI_URL.format(model=model), json=body, headers=headers)
            except httpx.HTTPError as exc:
                last = ImageGenError(type(exc).__name__)
                continue
            if resp.status_code == 429 or resp.status_code >= 500:
                last = ImageGenError(f"gemini {resp.status_code}")
                if attempt == 0:
                    await asyncio.sleep(2)
                continue
            if resp.status_code >= 400:
                raise ImageGenError(f"gemini {resp.status_code}")
            data = resp.json()
            if (data.get("promptFeedback") or {}).get("blockReason"):
                raise ImageRefused(data["promptFeedback"]["blockReason"])
            for cand in data.get("candidates") or []:
                for part in (cand.get("content") or {}).get("parts") or []:
                    inline = part.get("inlineData") or part.get("inline_data")
                    if inline and inline.get("data"):
                        return base64.b64decode(inline["data"])
            reasons = {c.get("finishReason") for c in data.get("candidates") or []}
            raise ImageRefused(",".join(sorted(r for r in reasons if r)) or "no image")
    raise last or ImageGenError("gemini")


async def generate_image(
    prompt: str, *, model: str | None = None, quality: str | None = None, meta: dict | None = None,
) -> bytes:
    """One picture for *prompt*: JPEG bytes, long side ≤ 1024 px. One paid call (and at most one
    retry of a provider error). *meta*, when given, gets the provider's token counts (OpenAI bills
    its image models by tokens) and the seconds it took."""
    meta = meta if meta is not None else {}
    model = model or settings.AI_IMAGE_MODEL
    started = time.monotonic()
    if provider_of(model) == "gemini":
        raw = await _gemini(prompt, model)
    else:
        raw = await _openai(prompt, model, quality or settings.AI_IMAGE_QUALITY, meta)
    try:
        jpeg = await asyncio.to_thread(_to_jpeg, raw)
    except Exception as exc:  # noqa: BLE001 — a picture we cannot read is the provider's failure
        raise ImageGenError("unreadable image") from exc
    meta["seconds"] = round(time.monotonic() - started, 1)
    log.info("image_gen.ok", model=model, seconds=meta["seconds"], bytes=len(jpeg), output_tokens=meta.get("output_tokens"))
    return jpeg
