"""
/media files must go out with their real Content-Type.

The backend image is a slim Debian without /etc/mime.types, so Python's mimetypes
did not know .glb (or even .webp) and StaticFiles sent both as
application/octet-stream. Browsers then could not tell what they were, and nginx's
gzip_types (which matches on the Content-Type) left 380 KB models uncompressed.
"""
import mimetypes

import pytest
from starlette.applications import Starlette
from starlette.routing import Mount
from starlette.staticfiles import StaticFiles
from starlette.testclient import TestClient

from app.core.media_types import MEDIA_TYPES, register_media_types


@pytest.fixture
def client(tmp_path, monkeypatch):
    # Start from a mimetypes table that knows none of our types, as in the slim image.
    monkeypatch.setattr(mimetypes, "_db", None)
    monkeypatch.setattr(mimetypes, "inited", False)
    monkeypatch.setattr(mimetypes, "knownfiles", [])
    register_media_types()
    for name in ("sofa.glb", "sofa.opt.glb", "thumb.webp", "scan.usdz", "scene.gltf"):
        (tmp_path / name).write_bytes(b"x" * 10)
    app = Starlette(routes=[Mount("/media", StaticFiles(directory=str(tmp_path)))])
    return TestClient(app)


@pytest.mark.parametrize(
    "path, expected",
    [
        ("/media/sofa.glb", "model/gltf-binary"),
        ("/media/sofa.opt.glb", "model/gltf-binary"),
        ("/media/thumb.webp", "image/webp"),
        ("/media/scan.usdz", "model/vnd.usdz+zip"),
        ("/media/scene.gltf", "model/gltf+json"),
    ],
)
def test_static_media_content_type(client, path, expected):
    resp = client.get(path)
    assert resp.status_code == 200
    assert resp.headers["content-type"].split(";")[0] == expected


def test_register_is_idempotent():
    register_media_types()
    register_media_types()
    for ext, media_type in MEDIA_TYPES.items():
        assert mimetypes.guess_type(f"a{ext}")[0] == media_type
