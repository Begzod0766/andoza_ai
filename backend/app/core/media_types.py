"""Content types for the files under /media that Python's mimetypes may not know.

The backend image is a slim Debian with no /etc/mime.types, so mimetypes knew
neither .glb nor .webp and StaticFiles (the /media mount in app.main) sent every
model and thumbnail as application/octet-stream. That also kept nginx from gzipping
the models, since gzip_types matches on the Content-Type.
"""
from __future__ import annotations

import mimetypes

MEDIA_TYPES: dict[str, str] = {
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".webp": "image/webp",
    ".usdz": "model/vnd.usdz+zip",
}


def register_media_types() -> None:
    """Teach mimetypes the types above. Safe to call more than once."""
    for ext, media_type in MEDIA_TYPES.items():
        mimetypes.add_type(media_type, ext)
