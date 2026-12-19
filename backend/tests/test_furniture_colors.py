"""The colours of a furniture model's picture, its background left out (AI design fidelity, 2026-12-19)."""
import io

from PIL import Image, ImageDraw

from app.services import product_description as pd


def _png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def _sofa_on(background, sofa=(232, 90, 30), mode="RGB") -> bytes:
    img = Image.new(mode, (200, 200), background)
    ImageDraw.Draw(img).rectangle([40, 70, 160, 140], fill=sofa + ((255,) if mode == "RGBA" else ()))
    return _png(img)


def test_white_background_is_not_a_colour_of_the_piece():
    colors = pd.object_colors(_sofa_on((255, 255, 255)))
    assert colors and pd.color_name(colors[0]) == "to'q sariq"
    assert all(pd.color_name(c) != "oq" for c in colors)


def test_transparent_background_is_left_out():
    colors = pd.object_colors(_sofa_on((0, 0, 0, 0), mode="RGBA"))
    assert pd.color_name(colors[0]) == "to'q sariq"
    assert all(pd.color_name(c) != "qora" for c in colors)


def test_a_white_sofa_on_white_is_still_white_when_it_fills_the_picture():
    # Nothing but the piece: the border is the piece, so it is kept.
    img = Image.new("RGB", (100, 100), (240, 240, 236))
    assert pd.color_name(pd.object_colors(_png(img))[0]) in ("oq", "sut rang")


def test_a_white_sofa_with_a_grey_outline_on_white():
    img = Image.new("RGB", (200, 200), (255, 255, 255))
    d = ImageDraw.Draw(img)
    d.rectangle([40, 70, 160, 140], fill=(236, 232, 222), outline=(120, 120, 120), width=3)
    colors = pd.object_colors(_png(img))
    assert pd.color_name(colors[0]) in ("oq", "sut rang", "bej")


def test_unreadable_bytes_give_nothing():
    assert pd.object_colors(b"not a picture") == []


# --- the beat task that fills furniture.ai_colors ---------------------------------------------------

async def test_fill_reads_each_unread_piece_and_marks_an_unreadable_one_empty():
    from app.tasks import furniture_colors as task

    sofa = _sofa_on((255, 255, 255))
    pictures = {"a.png": sofa, "b.png": None}
    saved: dict[str, list[str]] = {}

    async def load(limit):
        return [("id-a", "a.png"), ("id-b", "b.png")]

    async def fetch(key):
        if pictures[key] is None:
            raise FileNotFoundError(key)
        return pictures[key]

    async def save(rows):
        saved.update(rows)

    done = await task.fill_colors(load=load, fetch=fetch, save=save)
    assert done == 2
    assert pd.color_name(saved["id-a"][0]) == "to'q sariq"
    # Never read again every run: [] says "tried, nothing to read".
    assert saved["id-b"] == []


def test_fill_runs_on_the_beat():
    import celery_app

    entry = celery_app.app.conf.beat_schedule["fill-furniture-colors"]
    assert entry["task"] == "app.tasks.furniture_colors.fill_furniture_colors"
