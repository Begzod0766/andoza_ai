"""Drawing the inspiration pictures: OpenAI and Gemini, refusals, errors, the prompt."""
from __future__ import annotations

import base64
import io
from types import SimpleNamespace

import httpx
import pytest
import respx
from PIL import Image

from app.config import settings
from app.services import image_gen as ig


def _png(w=1536, h=1024) -> str:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (120, 90, 60)).save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode()


def _size(jpeg: bytes) -> tuple[int, int]:
    img = Image.open(io.BytesIO(jpeg))
    assert img.format == "JPEG"
    return img.size


@pytest.fixture(autouse=True)
def keys(monkeypatch):
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "g-test")


class _FakeImages:
    def __init__(self, result=None, exc=None):
        self.result, self.exc, self.kwargs = result, exc, None

    async def generate(self, **kwargs):
        self.kwargs = kwargs
        if self.exc:
            raise self.exc
        return self.result


def _openai(monkeypatch, **kw):
    images = _FakeImages(**kw)
    monkeypatch.setattr(ig, "_openai_client", lambda: SimpleNamespace(images=images))
    return images


async def test_openai_picture_becomes_a_small_jpeg(monkeypatch):
    images = _openai(monkeypatch, result=SimpleNamespace(data=[SimpleNamespace(b64_json=_png())]))
    out = await ig.generate_image("a room", model="gpt-image-1-mini", quality="low")
    assert max(_size(out)) == 1024
    assert images.kwargs["quality"] == "low" and images.kwargs["model"] == "gpt-image-1-mini"


async def test_openai_moderation_is_a_refusal(monkeypatch):
    from openai import BadRequestError

    req = httpx.Request("POST", "https://api.openai.com/v1/images/generations")
    exc = BadRequestError("blocked by safety system", response=httpx.Response(400, request=req),
                          body={"code": "moderation_blocked"})
    _openai(monkeypatch, exc=exc)
    with pytest.raises(ig.ImageRefused):
        await ig.generate_image("x", model="gpt-image-1-mini")


async def test_openai_no_picture_is_a_refusal(monkeypatch):
    _openai(monkeypatch, result=SimpleNamespace(data=[]))
    with pytest.raises(ig.ImageRefused):
        await ig.generate_image("x", model="gpt-image-1-mini")


@respx.mock
async def test_gemini_inline_picture_and_key_in_header():
    route = respx.post(url__regex=r".*/models/gemini-2.5-flash-image:generateContent$").mock(
        return_value=httpx.Response(200, json={"candidates": [{"content": {"parts": [
            {"text": "here"}, {"inlineData": {"mimeType": "image/png", "data": _png(1024, 768)}}]}}]})
    )
    out = await ig.generate_image("a room", model="gemini-2.5-flash-image")
    assert _size(out) == (1024, 768)
    req = route.calls[0].request
    assert req.headers["x-goog-api-key"] == "g-test"
    assert "g-test" not in str(req.url)


@respx.mock
async def test_gemini_safety_is_a_refusal():
    respx.post(url__regex=r".*generateContent$").mock(
        return_value=httpx.Response(200, json={"candidates": [{"finishReason": "SAFETY", "content": {"parts": []}}]})
    )
    with pytest.raises(ig.ImageRefused):
        await ig.generate_image("x", model="gemini-2.5-flash-image")


@respx.mock
async def test_gemini_server_error_twice_is_an_error(monkeypatch):
    monkeypatch.setattr(ig.asyncio, "sleep", lambda *_: _noop())
    route = respx.post(url__regex=r".*generateContent$").mock(return_value=httpx.Response(503))
    with pytest.raises(ig.ImageGenError):
        await ig.generate_image("x", model="gemini-2.5-flash-image")
    assert route.call_count == 2


async def _noop():
    return None


def test_prompt_has_room_size_and_no_text_clause():
    p = ig.inspiration_prompt("warm white walls", {"room_type": "yotoqxona", "width": 4, "depth": 3, "ceiling_h": 2.7})
    assert p.startswith("warm white walls")
    assert "bedroom" in p and "4.0 by 3.0" in p and "2.7" in p
    assert "No text" in p and "no people" in p


def test_key_check_follows_the_provider(monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    assert ig.image_key_set("gpt-image-1-mini")
    assert not ig.image_key_set("gemini-2.5-flash-image")
