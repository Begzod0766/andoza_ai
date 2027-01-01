"""
What measuring an uploaded model may cost (2027-01-02).

`glb_extent_units` runs on whatever file an account sends, a guest's included,
and one API process answers everybody. Its walk was bounded by depth alone, so
a small broken file could hold the server for hours. These tests count visits
and look at the answer, never at the clock.
"""
import asyncio
import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest

from app.core import glb_extent
from app.core.glb_extent import _MAX_STEPS, glb_extent_units
from app.core.model_files import MAX_GLB_JSON_BYTES, is_glb_with_meshes
from tests.test_user_model_scale import WARDROBE_MM, _glb, _upload
from tests.test_user_models import _as, _db, _user, client  # noqa: F401  (fixture)

SEED_MODELS = Path(glb_extent.__file__).parents[1] / "seed_data"


def _model(nodes: list, roots: list[int], primitives: int = 1) -> bytes:
    """A GLB of these nodes; its one mesh is a 1 × 2.7 × 1 box, drawn *primitives* times."""
    return _glb({
        "asset": {"version": "2.0"},
        "scenes": [{"nodes": roots}],
        "nodes": nodes,
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}] * primitives}],
        "accessors": [{"componentType": 5126, "count": 8, "type": "VEC3", "min": [0, 0, 0], "max": [1, 2.7, 1]}],
    })


@pytest.fixture
def visits(monkeypatch):
    """The nodes the walk has entered, one entry a visit."""
    entered = []
    local = glb_extent._local
    monkeypatch.setattr(glb_extent, "_local", lambda node: entered.append(1) or local(node))
    return entered


class TestANodeEnteredTwice:
    """glTF: nodes are a strict tree, so no node has two parents."""

    def test_work_does_not_double_with_every_level(self, visits):
        levels = 12
        nodes = [{"children": [i + 1, i + 1]} for i in range(levels)] + [{"mesh": 0}]
        assert glb_extent_units(_model(nodes, [0])) is None
        assert len(visits) <= len(nodes)

    @pytest.mark.parametrize("nodes,roots", [
        ([{"children": [1, 2]}, {"children": [3]}, {"children": [3]}, {"mesh": 0}], [0]),  # two parents
        ([{"children": [1]}, {"mesh": 0, "children": [0]}], [0]),  # a cycle
        ([{"mesh": 0}], [0, 0]),  # one root twice
        ([{"children": [1]}, {"mesh": 0}], [0, 1]),  # a root that is also a child
    ])
    def test_is_not_measured(self, visits, nodes, roots):
        assert glb_extent_units(_model(nodes, roots)) is None
        assert len(visits) <= len(nodes)


class TestTooMuchToWalk:
    def test_nodes(self, visits):
        nodes = [{"mesh": 0}] + [{}] * _MAX_STEPS
        assert glb_extent_units(_model(nodes, list(range(len(nodes))))) is None
        assert len(visits) <= _MAX_STEPS

    def test_nodes_times_primitives(self, visits):
        # Many nodes may draw one mesh, so a valid file multiplies without sharing a node.
        side = int(_MAX_STEPS ** 0.5) + 1
        assert glb_extent_units(_model([{"mesh": 0}] * side, list(range(side)), primitives=side)) is None
        assert len(visits) < side

    def test_json_is_not_even_parsed(self, monkeypatch):
        # json.loads keeps the GIL from start to end: a thread does not help there.
        body = b" " * (MAX_GLB_JSON_BYTES + 4)
        parsed = []
        monkeypatch.setattr(glb_extent.json, "loads", lambda text: parsed.append(1))
        header = b"glTF" + (2).to_bytes(4, "little") + (20 + len(body)).to_bytes(4, "little")
        glb = header + len(body).to_bytes(4, "little") + b"JSON" + body
        assert glb_extent_units(glb) is None
        assert is_glb_with_meshes(glb) is False
        assert parsed == []


class TestWhatOneStepCosts:
    """Text where a number belongs is refused at once: it can be megabytes long."""

    def test_text_in_a_box(self):
        # numpy would read it as a number, again for every primitive that names the box.
        glb = _model([{"mesh": 0}], [0]).replace(b"[1, 2.7, 1]", b'[1, "3", 1]')
        assert glb_extent_units(glb) is None

    def test_text_in_a_rotation(self):
        class Text(str):
            def __mul__(self, times):
                raise AssertionError("the text would be repeated in memory")

        with pytest.raises(TypeError):
            glb_extent._local({"rotation": [Text("a"), 1000, 0, 1]})


class TestOrdinaryModels:
    def test_as_many_steps_as_allowed(self):
        nodes = [{"mesh": 0}] + [{}] * (_MAX_STEPS - 2)  # the mesh's one primitive is a step too
        assert glb_extent_units(_model(nodes, list(range(len(nodes))))) == pytest.approx(2.7)

    def test_one_mesh_on_several_nodes(self):
        nodes = [{"mesh": 0}, {"mesh": 0, "translation": [9, 0, 0]}]
        assert glb_extent_units(_model(nodes, [0, 1])) == pytest.approx(10)

    def test_every_model_we_ship_is_far_below_the_limits(self, visits):
        paths = sorted(SEED_MODELS.glob("**/*.glb"))
        assert paths
        for path in paths:
            visits.clear()
            data = path.read_bytes()
            assert glb_extent_units(data), path.name
            assert len(visits) * 50 < _MAX_STEPS, path.name
            assert int.from_bytes(data[12:16], "little") * 50 < MAX_GLB_JSON_BYTES, path.name


@pytest.mark.parametrize("body", [
    [1],
    {"nodes": [{}]},  # no scene
    {"scenes": [{"nodes": [0]}], "nodes": [[1]]},
    {"scenes": [{"nodes": [0]}], "nodes": [{"translation": [10 ** 400, 0, 0]}]},
])
def test_json_of_the_wrong_shape_is_unmeasured_not_an_error(body):
    assert glb_extent_units(_glb(body)) is None


def test_json_nested_too_deep_is_unmeasured_not_an_error():
    body = b'{"meshes":' + b"[" * 200_000 + b"]" * 200_000 + b"} "
    glb = b"glTF" + (2).to_bytes(4, "little") + (20 + len(body)).to_bytes(4, "little")
    glb += len(body).to_bytes(4, "little") + b"JSON" + body
    with pytest.raises(RecursionError):
        json.loads(body)
    assert glb_extent_units(glb) is None
    assert is_glb_with_meshes(glb) is False


@patch("app.routers.user_models.upload_file", new_callable=AsyncMock, return_value="models/u/a.glb")
class TestUpload:
    def test_measures_off_the_event_loop(self, upload_mock, client):  # noqa: F811
        on_the_loop = []

        def measure(data):
            try:
                asyncio.get_running_loop()
                on_the_loop.append(True)
            except RuntimeError:
                on_the_loop.append(False)
            return 2700.0

        _as(_user(), _db())
        with patch("app.routers.user_models.glb_extent_units", measure):
            assert _upload(client, WARDROBE_MM, "0.001").status_code == 201
        assert on_the_loop == [False]

    def test_a_file_over_the_limit_is_held_to_the_scale_range_only(self, upload_mock, client):  # noqa: F811
        # Like any file whose size the JSON does not tell: the browser has already drawn it.
        shared = _model([{"children": [1, 1]}, {"mesh": 0}], [0])
        _as(_user(), _db())
        assert _upload(client, shared, "10").status_code == 201  # measured, it would be 27 m
        assert _upload(client, shared, "11").status_code == 422
