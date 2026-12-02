"""
The scale an uploaded model is stored with (phone QA #440, 2026-12-02).

`scale` turns the GLB's own units into metres; the studio draws the model at
that size. It was saved as sent, so a wrong value put a giant in the room: a
GLB authored in millimetres (a 2.7 m wardrobe is 2700 units) saved with 0.33
stood about 900 m tall. The studio's `extractSceneInfo` never picks a scale
above 1 and caps an import at 4 m; the API now holds every upload to the same
sense: a finite scale in (0, 10], and the model it gives between 1 cm and
10 m in its largest dimension.
"""
import io
import json
import math
import struct
from unittest.mock import AsyncMock, patch

import pytest

from app.core.glb_extent import glb_extent_units
from tests.test_user_models import GLB, _as, _db, _user, client  # noqa: F401  (fixture)


def _glb(gltf: dict) -> bytes:
    """A GLB with this JSON chunk and an empty binary one: the extent comes from
    the accessors' min/max, as glTF requires them for POSITION."""
    body = json.dumps(gltf).encode()
    body += b" " * (-len(body) % 4)
    chunks = struct.pack("<II", len(body), 0x4E4F534A) + body
    chunks += struct.pack("<II", 0, 0x004E4942)
    return b"glTF" + struct.pack("<II", 2, 12 + len(chunks)) + chunks


def _box(min_, max_, node: dict | None = None, parent: dict | None = None) -> bytes:
    """One mesh of one primitive whose positions span min_..max_, under an
    optional node transform and an optional parent node."""
    nodes = [{"mesh": 0, **(node or {})}]
    roots = [0]
    if parent is not None:
        nodes.append({"children": [0], **parent})
        roots = [1]
    return _glb({
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": roots}],
        "nodes": nodes,
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
        "accessors": [{"componentType": 5126, "count": 8, "type": "VEC3", "min": min_, "max": max_}],
    })


# A wardrobe authored in millimetres: 1200 × 2700 × 600 units.
WARDROBE_MM = _box([-600, 0, -300], [600, 2700, 300])


class TestExtent:
    def test_reads_the_positions_box(self):
        assert glb_extent_units(WARDROBE_MM) == pytest.approx(2700)

    def test_follows_node_scale_and_parents(self):
        # Blender's cm export: metres of geometry under a 100× node (here, its parent).
        glb = _box([-0.6, 0, -0.3], [0.6, 2.7, 0.3], parent={"scale": [100, 100, 100]})
        assert glb_extent_units(glb) == pytest.approx(270)

    def test_follows_a_matrix(self):
        m = [10, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10, 0, 5, 5, 5, 1]
        assert glb_extent_units(_box([0, 0, 0], [1, 2, 1], node={"matrix": m})) == pytest.approx(20)

    def test_follows_a_rotation(self):
        # A quarter turn about z lays the 2.7 tall box on its side: still 2.7 across.
        s = math.sqrt(0.5)
        glb = _box([-0.6, 0, -0.3], [0.6, 2.7, 0.3], node={"rotation": [0, 0, s, s]})
        assert glb_extent_units(glb) == pytest.approx(2.7)

    def test_is_none_for_what_it_cannot_read(self):
        assert glb_extent_units(GLB) is None
        assert glb_extent_units(b"glTF") is None
        assert glb_extent_units(_glb({"asset": {"version": "2.0"}})) is None


def _upload(client, glb: bytes, scale: str):  # noqa: F811
    return client.post(
        "/api/v1/user-models",
        files={"file": ("shkaf.glb", io.BytesIO(glb), "model/gltf-binary")},
        data={"name": "shkaf", "scale": scale},
    )


@patch("app.routers.user_models.upload_file", new_callable=AsyncMock, return_value="models/u/a.glb")
class TestUploadScale:
    @pytest.mark.parametrize("scale", ["0", "-0.01", "10.5", "1000", "nan", "inf"])
    def test_rejects_a_scale_out_of_range(self, upload_mock, client, scale):  # noqa: F811
        _as(_user(), _db())
        response = _upload(client, GLB, scale)
        assert response.status_code == 422
        assert upload_mock.await_count == 0

    def test_rejects_a_scale_that_makes_a_giant(self, upload_mock, client):  # noqa: F811
        # The QA's case: millimetres saved as if a third of a metre — 2700 × 0.33 ≈ 900 m.
        _as(_user(), _db())
        response = _upload(client, WARDROBE_MM, "0.33")
        assert response.status_code == 422
        assert "m" in response.json()["detail"]
        assert upload_mock.await_count == 0

    def test_rejects_a_scale_that_makes_a_crumb(self, upload_mock, client):  # noqa: F811
        # A metre model read as millimetres: a 2.7 m wardrobe 2.7 mm tall.
        _as(_user(), _db())
        metres = _box([-0.6, 0, -0.3], [0.6, 2.7, 0.3])
        assert _upload(client, metres, "0.001").status_code == 422
        assert upload_mock.await_count == 0

    @pytest.mark.parametrize("glb,scale", [
        (WARDROBE_MM, "0.001"),  # extractSceneInfo's own mm pick: 2.7 m
        (_box([-60, 0, -30], [60, 270, 30]), "0.01"),  # cm: 2.7 m
        (_box([-0.6, 0, -0.3], [0.6, 2.7, 0.3]), "1"),  # metres
        (_box([-1, 0, -1], [1, 4000, 1]), str(4 / 4000)),  # the 4 m safety net
    ])
    def test_accepts_what_the_studio_computes(self, upload_mock, client, glb, scale):  # noqa: F811
        _as(_user(), _db())
        assert _upload(client, glb, scale).status_code == 201

    def test_a_file_it_cannot_measure_is_held_to_the_range_only(self, upload_mock, client):  # noqa: F811
        # Draco or anything else it cannot read: the bounds still apply, the size check cannot.
        _as(_user(), _db())
        assert _upload(client, GLB, "0.33").status_code == 201
