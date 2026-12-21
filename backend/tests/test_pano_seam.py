"""A 360 render must meet itself where its left and right edges join."""
from __future__ import annotations

import io
from unittest.mock import AsyncMock, patch

import numpy as np
import pytest
import respx
from httpx import Response
from PIL import Image

from app.services.pano_seam import edge_difference, make_wrap_seamless

W, H = 1200, 600


def jpeg(array: np.ndarray, quality: int = 95) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(np.clip(array, 0, 255).astype(np.uint8)).save(buf, "JPEG", quality=quality)
    return buf.getvalue()


def decode(data: bytes) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(data)).convert("RGB"), dtype=np.float32)


def room(width: int = W, height: int = H, left_boost: float = 0.0) -> np.ndarray:
    """A smooth, periodic 'room' (it wraps by construction), with the left edge optionally brighter."""
    x = np.linspace(0, 1, width, endpoint=False)[None, :, None]
    y = np.linspace(0, 1, height)[:, None, None]
    img = np.tile(110 + 50 * np.sin(2 * np.pi * x) + 25 * y, (1, 1, 3)).astype(np.float32)
    img[:, : width // 10] += left_boost
    return img


def test_a_tone_jump_at_the_join_is_removed():
    seamed = jpeg(room(left_boost=40))
    before = decode(seamed)
    assert edge_difference(before) > 30
    after = decode(make_wrap_seamless(seamed))
    assert edge_difference(after) < 3


def test_the_picture_away_from_the_join_is_left_alone():
    seamed = jpeg(room(left_boost=40))
    before, after = decode(seamed), decode(make_wrap_seamless(seamed))
    middle = slice(int(W * 0.3), int(W * 0.7))
    assert np.abs(before[:, middle] - after[:, middle]).mean() < 0.5


def test_the_correction_follows_the_rows_not_a_flat_tint():
    # Only the top half of the left edge is brighter: the bottom half must not be dimmed or brightened.
    img = room()
    img[: H // 2, : W // 10] += 50
    before, after = decode(jpeg(img)), decode(make_wrap_seamless(jpeg(img)))
    bottom = slice(int(H * 0.8), H)
    assert np.abs(before[bottom, :40] - after[bottom, :40]).mean() < 3


def test_a_picture_that_already_meets_itself_is_returned_unchanged():
    seamless = jpeg(room())
    assert make_wrap_seamless(seamless) == seamless


def test_a_picture_that_is_not_a_2_to_1_panorama_is_returned_unchanged():
    flat = jpeg(room(width=900, height=600, left_boost=60))  # 3:2, a plain render
    assert make_wrap_seamless(flat) == flat


@pytest.mark.parametrize("data", [b"", b"not an image", jpeg(room(left_boost=40))[:200]])
def test_anything_unreadable_comes_back_as_it_was(data):
    assert make_wrap_seamless(data) == data


def test_the_result_is_a_jpeg_of_the_same_size():
    out = make_wrap_seamless(jpeg(room(left_boost=40)))
    image = Image.open(io.BytesIO(out))
    assert image.format == "JPEG" and image.size == (W, H)


def test_the_join_becomes_a_gradient_not_a_step_when_the_content_differs():
    # The two ends show different things (a dark band on the right edge only): no tone fix can
    # match them, so the join is softened instead of left as a hard step.
    img = room()
    img[:, -W // 50:] = 20
    before = decode(jpeg(img))
    after = decode(make_wrap_seamless(jpeg(img)))
    step = lambda a: np.abs(a[:, 0] - a[:, -1]).mean()
    assert step(after) < step(before) * 0.5


@respx.mock
async def test_a_render_is_stored_with_its_join_matched():
    from app.tasks import media

    seamed = jpeg(room(left_boost=40))
    respx.get("https://provider.example/out.jpg").mock(return_value=Response(200, content=seamed))
    stored = {}

    async def fake_upload(content, key, content_type):
        stored["content"] = content
        return f"/media/{key}"

    with patch("app.core.storage.upload_file", new=AsyncMock(side_effect=fake_upload)):
        key, url = await media._keep_remote_image("user-1", "https://provider.example/out.jpg")

    assert key.startswith("renders/user-1/") and url == f"/media/{key}"
    assert edge_difference(decode(stored["content"])) < 3


# ---------------------------------------------------------------- wrap padding (the shapes)

from app.services.pano_seam import PAD_SHARE, pad_for_wrap, unwrap_padded  # noqa: E402


def cove_room(width: int = W, height: int = H) -> np.ndarray:
    """A wrapping room with a dark ceiling cove line at a fixed height and a periodic floor pattern."""
    img = room(width, height)
    cove = int(height * 0.2)
    img[cove - 2: cove + 2] = 30
    x = np.arange(width)
    stripes = ((x * 12 // width) % 2 == 0)
    img[int(height * 0.8):, stripes] -= 40
    return img


def provider(sent: bytes, *, budget: int = 1344 * 672, drift: float = 0.06, reach: float = 0.025) -> bytes:
    """A stand-in for the render model: like the real one it keeps the aspect, scales to a fixed pixel
    budget in steps of 16, and draws badly near the picture's edges, where it has nothing beyond:
    each column is shifted up (left edge) or down (right edge), most at the edge, fading inward."""
    img = decode(sent)
    h, w, _ = img.shape
    scale = (budget / (w * h)) ** 0.5
    ow, oh = int(w * scale) // 16 * 16, int(h * scale) // 16 * 16
    img = np.asarray(Image.fromarray(img.astype(np.uint8)).resize((ow, oh), Image.LANCZOS), dtype=np.float32)
    x = np.arange(ow)
    shift = drift * oh * (np.exp(-x / (reach * ow)) - np.exp(-(ow - 1 - x) / (reach * ow)))
    rows = np.arange(oh)[:, None]
    src = np.clip(np.round(rows - shift[None, :]).astype(int), 0, oh - 1)
    out = img[src, x[None, :]]
    return jpeg(out)


def cove_row(img: np.ndarray, column: int) -> int:
    """The row of the cove line (the darkest row of the top third) in a column."""
    top = img[: img.shape[0] // 3, column].mean(axis=1)
    return int(top.argmin())


def wrap_jump(img: np.ndarray) -> int:
    return abs(cove_row(img, -1) - cove_row(img, 0))


def test_a_panorama_is_padded_with_its_own_left_edge():
    src = cove_room(1000, 500)
    padded, share = pad_for_wrap(jpeg(src))
    out = decode(padded)
    pad = round(1000 * PAD_SHARE)
    assert out.shape[:2] == (500, 1000 + pad) and share == pytest.approx(pad / 1000)
    assert np.abs(out[:, 1000:] - out[:, :pad]).mean() < 3  # the strip is the left edge again


@pytest.mark.parametrize("data", [jpeg(room(width=900, height=600)), b"", b"not an image"])
def test_only_a_readable_2_to_1_panorama_is_padded(data):
    assert pad_for_wrap(data) is None


def test_an_untouched_reply_comes_back_as_the_panorama_that_was_sent():
    src = cove_room(1000, 500)
    padded, share = pad_for_wrap(jpeg(src))
    out = decode(unwrap_padded(padded, share))
    assert out.shape[:2] == (500, 1000)
    assert np.abs(out - decode(jpeg(src))).mean() < 2


def test_a_scaled_reply_comes_back_2_to_1_at_its_own_height():
    padded, share = pad_for_wrap(jpeg(cove_room(4000, 2000)))
    reply = provider(padded, drift=0)
    out = decode(unwrap_padded(reply, share))
    rh = decode(reply).shape[0]
    assert out.shape[:2] == (rh, 2 * rh)


def test_a_cropped_reply_keeps_its_left_2_to_1_part():
    padded, share = pad_for_wrap(jpeg(cove_room(1000, 500)))
    cropped = jpeg(decode(padded)[:, :1000])  # the service cut it back to 2:1 itself
    out = decode(unwrap_padded(cropped, share))
    assert out.shape[:2] == (500, 1000)


def test_unreadable_reply_is_returned_as_it_came():
    assert unwrap_padded(b"nope", 0.15) == b"nope"


def test_the_cove_meets_itself_across_the_join_when_the_model_draws_the_edges_badly():
    src = jpeg(cove_room(4000, 2000))
    # Before: the panorama sent as it is. The two edges are drawn at different heights (the tone
    # fix only smears the step, so it is measured on the reply itself).
    assert wrap_jump(decode(provider(src))) > 40
    # After: padded, rendered, unwrapped. The join is drawn as one.
    padded, share = pad_for_wrap(src)
    fixed = decode(unwrap_padded(provider(padded), share))
    assert fixed.shape[1] == 2 * fixed.shape[0]
    assert wrap_jump(fixed) <= 2
    # And nowhere along the picture does the cove jump between neighbouring columns.
    rows = np.array([cove_row(fixed, c) for c in range(fixed.shape[1])])
    steps = np.abs(np.diff(np.concatenate([rows, rows[:1]])))
    assert steps.max() <= 4


@respx.mock
async def test_a_padded_render_is_stored_unwrapped():
    from app.tasks import media

    padded, share = pad_for_wrap(jpeg(cove_room(2000, 1000)))
    reply = provider(padded)
    expected = unwrap_padded(reply, share)
    assert edge_difference(decode(expected)) > 3  # real floor stripes at the wrap
    respx.get("https://provider.example/out.jpg").mock(return_value=Response(200, content=reply))
    stored = {}

    async def fake_upload(content, key, content_type):
        stored["content"] = content
        return f"/media/{key}"

    with patch("app.core.storage.upload_file", new=AsyncMock(side_effect=fake_upload)):
        await media._keep_remote_image("user-1", "https://provider.example/out.jpg", wrap_pad=share)

    assert stored["content"] == expected
    out = decode(stored["content"])
    assert out.shape[1] == 2 * out.shape[0] and wrap_jump(out) <= 2


async def test_the_render_task_pads_a_panorama_and_keeps_it_2_to_1():
    import base64
    from unittest.mock import MagicMock

    from app.tasks import media

    source = jpeg(cove_room(2000, 1000))
    sent = {}

    async def render_interior(image, **kw):
        sent["image"] = base64.b64decode(image.split(",", 1)[1])
        return "https://cdn.test/r.jpg"

    client = MagicMock(render_interior=AsyncMock(side_effect=render_interior), auto_prompt=AsyncMock())
    fetched = MagicMock(raise_for_status=MagicMock())
    http = MagicMock(get=AsyncMock(side_effect=lambda url: (setattr(fetched, "content", provider(sent["image"])), fetched)[1]))
    http.__aenter__ = AsyncMock(return_value=http)
    http.__aexit__ = AsyncMock(return_value=False)
    with patch("app.core.storage.download_file", new=AsyncMock(return_value=source)), \
         patch("app.core.storage.upload_file", new=AsyncMock(return_value="/media/x.jpg")) as up, \
         patch("app.core.storage.delete_file", new=AsyncMock()), \
         patch("app.services.myarchitect.get_myarchitect_client", return_value=client), \
         patch("httpx.AsyncClient", return_value=http), \
         patch.object(media, "_save_render", new=AsyncMock()), \
         patch("app.services.push.notify"):
        out = await media._render_room_image("u1", "k", "image/jpeg", "a room")

    assert out["status"] == "ok"
    w, h = Image.open(io.BytesIO(sent["image"])).size
    assert w == 2000 + round(2000 * PAD_SHARE) and h == 1000
    kept = decode(up.await_args.args[0])
    assert kept.shape[1] == 2 * kept.shape[0] and wrap_jump(kept) <= 2


async def test_the_render_task_sends_a_plain_frame_as_it_is():
    from unittest.mock import MagicMock

    from app.services.myarchitect import to_data_uri
    from app.tasks import media

    frame = jpeg(room(width=1200, height=800))
    client = MagicMock(render_interior=AsyncMock(return_value="https://cdn.test/r.jpg"), auto_prompt=AsyncMock())
    fetched = MagicMock(content=frame, raise_for_status=MagicMock())
    http = MagicMock(get=AsyncMock(return_value=fetched))
    http.__aenter__ = AsyncMock(return_value=http)
    http.__aexit__ = AsyncMock(return_value=False)
    with patch("app.core.storage.download_file", new=AsyncMock(return_value=frame)), \
         patch("app.core.storage.upload_file", new=AsyncMock(return_value="/media/x.jpg")) as up, \
         patch("app.core.storage.delete_file", new=AsyncMock()), \
         patch("app.services.myarchitect.get_myarchitect_client", return_value=client), \
         patch("httpx.AsyncClient", return_value=http), \
         patch.object(media, "_save_render", new=AsyncMock()), \
         patch("app.services.push.notify"):
        await media._render_room_image("u1", "k", "image/jpeg", "a room")

    assert client.render_interior.await_args.args[0] == to_data_uri(frame, "image/jpeg")
    assert up.await_args.args[0] == frame


def test_tone_matching_preserves_wallpaper_detail_at_the_wrap():
    img = room(left_boost=40)
    img += 30 * np.sin(np.arange(W) * np.pi / 4)[None, :, None]
    src = jpeg(img)
    before, after = decode(src), decode(make_wrap_seamless(src))
    assert edge_difference(after) < 3
    for strip in (slice(0, 16), slice(-16, None)):
        detail = np.abs(np.diff(before[:, strip], axis=1)).mean()
        assert np.abs(np.diff(after[:, strip], axis=1)).mean() > 0.9 * detail


def test_provider_removing_padding_still_gets_tone_correction():
    src = jpeg(room(left_boost=40))
    assert edge_difference(decode(unwrap_padded(src, PAD_SHARE))) < 3


def test_matching_exposure_with_fine_texture_does_not_trigger_a_rewrite():
    img = room()
    # Alternating rows of pattern have opposite gradients across the wrap.
    img[:, :10] += np.where(np.arange(H) % 2, 16, -16)[:, None, None]
    src = jpeg(img)
    assert edge_difference(decode(src)) > 10
    assert make_wrap_seamless(src) == src
