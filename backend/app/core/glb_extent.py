"""
How large a GLB is in its own units, read from its JSON chunk alone.

glTF requires every POSITION accessor to carry its `min`/`max`, so the box of a
model is the union of those boxes carried through the node transforms of its
scene — the same box three.js's `Box3.setFromObject` gives the studio's
`extractSceneInfo`, up to rotation (a turned box is measured by its corners,
so never smaller). No vertex is read, so a Draco-compressed mesh measures the
same and a 100 MB upload costs nothing to check.
"""
from __future__ import annotations

import json
import struct

import numpy as np

_JSON_CHUNK = 0x4E4F534A


def _gltf_json(data: bytes) -> dict | None:
    if len(data) < 20 or data[:4] != b"glTF":
        return None
    length, kind = struct.unpack_from("<II", data, 12)
    if kind != _JSON_CHUNK or 20 + length > len(data):
        return None
    return json.loads(data[20:20 + length])


def _local(node: dict) -> np.ndarray:
    if "matrix" in node:
        return np.array(node["matrix"], dtype=float).reshape(4, 4).T  # glTF is column-major
    x, y, z, w = node.get("rotation", (0, 0, 0, 1))
    r = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])
    m = np.eye(4)
    m[:3, :3] = r * np.array(node.get("scale", (1, 1, 1)), dtype=float)
    m[:3, 3] = node.get("translation", (0, 0, 0))
    return m


def glb_extent_units(data: bytes) -> float | None:
    """The model's largest dimension in its own units, or None when the file
    does not say (not a GLB, no scene, no positions with min/max)."""
    try:
        gltf = _gltf_json(data)
        if not gltf:
            return None
        nodes = gltf.get("nodes", [])
        meshes = gltf.get("meshes", [])
        accessors = gltf.get("accessors", [])
        scenes = gltf.get("scenes", [])
        roots = scenes[gltf.get("scene", 0)]["nodes"] if scenes else range(len(nodes))
        corners: list[np.ndarray] = []
        stack = [(i, np.eye(4), 0) for i in roots]
        while stack:
            i, parent, depth = stack.pop()
            if depth > 64:  # a cycle, or nothing worth measuring
                return None
            node = nodes[i]
            world = parent @ _local(node)
            if "mesh" in node:
                for prim in meshes[node["mesh"]].get("primitives", []):
                    acc = accessors[prim["attributes"]["POSITION"]]
                    lo, hi = acc["min"], acc["max"]
                    box = np.array([[x, y, z, 1] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])], dtype=float)
                    corners.append((box @ world.T)[:, :3])
            stack.extend((c, world, depth + 1) for c in node.get("children", []))
        if not corners:
            return None
        pts = np.vstack(corners)
        extent = float((pts.max(axis=0) - pts.min(axis=0)).max())
        return extent if np.isfinite(extent) else None
    except (ValueError, KeyError, IndexError, TypeError, struct.error, json.JSONDecodeError):
        return None
