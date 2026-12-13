"""Catalogue face files (2026-12-13): only rows still as looked at change, and a shop's row never."""
import importlib.util
import io
import json
import sys
from pathlib import Path

import pytest
from PIL import Image

_SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
_SPEC = importlib.util.spec_from_file_location("catalog_3d_faces", _SCRIPTS / "catalog_3d_faces.py")
script = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = script  # its dataclasses look themselves up there
_SPEC.loader.exec_module(script)

Row = script.Row

TILE = {"id": "t", "name": "Kafel 600x600 мм", "image_url": "/media/materials/demo/t.webp",
        "crop": [0, 0, 40, 40], "tile_mm": [600, 600], "surface": "both"}
BOARD = {"id": "b", "name": "Ламинат 8×193×1282 мм", "image_url": "/media/materials/demo/b.webp",
         "crop": [0, 10, 60, 50], "plank_mm": 193, "plank_px": 20, "face_mm": [579, 386]}
DATA = {"faces": [TILE, BOARD], "no_face": [{"id": "n", "name": "Interyer", "reason": "interyer surati"}]}


def _rows(**over):
    rows = {
        "t": Row("Kafel 600x600 мм", "/media/materials/demo/t.webp", None, False),
        "b": Row("Ламинат 8×193×1282 мм", "/media/materials/demo/b.webp", None, False),
        "n": Row("Interyer", "/media/materials/demo/n.webp", None, False),
    }
    rows.update(over)
    return rows


def test_a_tile_gets_its_face_key_size_and_surface():
    changes, skips = script.plan(DATA, _rows())
    tile = next(c for c in changes if c.id == "t")
    assert tile.values == {"texture_key": "materials/faces/t.webp", "tile_w_mm": 600, "tile_h_mm": 600, "surface": "both"}
    assert tile.crop == (0, 0, 40, 40)


def test_a_board_gets_the_floor_area_its_face_shows():
    changes, _ = script.plan(DATA, _rows())
    board = next(c for c in changes if c.id == "b")
    assert board.values == {"texture_key": "materials/faces/b.webp", "face_w_mm": 579, "face_h_mm": 386}


def test_the_face_key_is_what_the_model_serves():
    from app.models.material import FACE_KEY_PREFIX

    assert script.FACE_KEY_PREFIX == FACE_KEY_PREFIX


def test_rows_without_a_face_are_listed_with_their_reason():
    _, skips = script.plan(DATA, _rows())
    assert [(s.id, s.reason) for s in skips] == [("n", "interyer surati")]


def test_a_tile_size_or_surface_already_set_is_kept():
    rows = _rows(t=Row("Kafel 600x600 мм", "/media/materials/demo/t.webp", None, False, 300, 300, "pol"))
    changes, _ = script.plan(DATA, rows)
    assert next(c for c in changes if c.id == "t").values == {"texture_key": "materials/faces/t.webp"}


@pytest.mark.parametrize(
    "row, reason",
    [
        (Row("Ламинат", "/media/materials/demo/b.webp", "materials/x.jpg", True), "seller"),
        (Row("Ламинат", "/media/materials/demo/other.webp", None, False), "image is now"),
        (Row("Ламинат", "/media/materials/demo/b.webp", "materials/x.jpg", False), "texture_key is now"),
    ],
)
def test_a_row_changed_since_is_left_alone(row, reason):
    changes, skips = script.plan(DATA, _rows(b=row))
    assert "b" not in {c.id for c in changes}
    assert any(s.id == "b" and reason in s.reason for s in skips)


def test_a_missing_row_is_reported():
    rows = _rows()
    del rows["b"]
    _, skips = script.plan(DATA, rows)
    assert any(s.id == "b" and s.reason == "not found" for s in skips)


def test_a_seed_pattern_key_is_replaced():
    rows = _rows(t=Row("Kafel 600x600 мм", "/media/materials/demo/t.webp", "tile_ceramic", False))
    changes, _ = script.plan(DATA, rows)
    assert next(c for c in changes if c.id == "t").values["texture_key"] == "materials/faces/t.webp"


def test_run_twice_the_second_changes_nothing():
    done = _rows(
        t=Row("Kafel 600x600 мм", "/media/materials/demo/t.webp", "materials/faces/t.webp", False, 600, 600, "both"),
        b=Row("Ламинат 8×193×1282 мм", "/media/materials/demo/b.webp", "materials/faces/b.webp", False,
              face_w_mm=579, face_h_mm=386),
    )
    changes, _ = script.plan(DATA, done)
    assert changes == []


def test_cut_face_crops_to_webp():
    im = Image.new("RGB", (60, 60), "white")
    im.paste((200, 0, 0), (0, 0, 60, 10))  # a "label" band on top
    buf = io.BytesIO()
    im.save(buf, "PNG")
    face, size = script.cut_face(buf.getvalue(), (0, 10, 60, 50))
    assert size == (60, 40)
    out = Image.open(io.BytesIO(face))
    assert out.format == "WEBP"
    r, g, b = out.convert("RGB").getpixel((30, 2))
    assert r > 240 and g > 240  # the band is gone


def test_cut_face_refuses_a_crop_outside_the_picture():
    buf = io.BytesIO()
    Image.new("RGB", (20, 20)).save(buf, "PNG")
    with pytest.raises(ValueError):
        script.cut_face(buf.getvalue(), (0, 0, 30, 20))


def test_the_shipped_list_is_consistent():
    data = json.loads(script.DATA.read_text(encoding="utf-8"))
    ids = [f["id"] for f in data["faces"]] + [s["id"] for s in data["no_face"]]
    assert len(ids) == len(set(ids))
    for f in data["faces"]:
        x0, y0, x1, y1 = f["crop"]
        assert x0 < x1 and y0 < y1
        assert ("tile_mm" in f) != ("face_mm" in f), f["name"]
        if "face_mm" in f:  # the floor area follows from the cut and the plank pitch
            assert abs(f["face_mm"][0] - (x1 - x0) * f["plank_mm"] / f["plank_px"]) <= 1
            assert abs(f["face_mm"][1] - (y1 - y0) * f["plank_mm"] / f["plank_px"]) <= 1
        else:
            assert f["surface"] in ("pol", "devor", "both")
    for s in data["no_face"]:
        assert s["reason"]


def test_a_size_only_tile_gets_its_size_and_no_face():
    data = {"sizes": [{"id": "s", "name": "Estima 60×60", "tile_mm": [600, 600]}]}
    rows = {"s": Row("Estima 60×60", "https://picsum.photos/x", "concrete", False)}
    changes, _ = script.plan(data, rows)
    assert len(changes) == 1 and changes[0].crop is None
    assert changes[0].values == {"tile_w_mm": 600, "tile_h_mm": 600}
    rows = {"s": Row("Estima 60×60", "https://picsum.photos/x", "concrete", False, 600, 600)}
    assert script.plan(data, rows)[0] == []


def test_flatten_evens_out_the_shop_light():
    """A board photo brighter in the middle than at its edges comes out even, so patches laid
    side by side do not read as a grid."""
    import numpy as np

    x = np.linspace(-1, 1, 120)
    light = 1.0 - 0.4 * (x[None, :] ** 2 + x[:, None] ** 2) / 2
    arr = (np.stack([200 * light, 160 * light, 110 * light], axis=2)).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, "PNG")
    raw, _ = script.cut_face(buf.getvalue(), (0, 0, 120, 120))
    even, _ = script.cut_face(buf.getvalue(), (0, 0, 120, 120), flatten=True)

    def spread(b):
        g = np.asarray(Image.open(io.BytesIO(b)).convert("L"), dtype=float)
        return g[50:70, 50:70].mean() - g[:10, :10].mean()

    assert spread(raw) > 25
    assert abs(spread(even)) < spread(raw) / 3
