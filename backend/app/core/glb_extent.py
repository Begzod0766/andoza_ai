"""
How large a GLB is in its own units, read from its JSON chunk alone.

glTF requires every POSITION accessor to carry its `min`/`max`, so the box of a
model is the union of those boxes carried through the node transforms of its
scene — the same box three.js's `Box3.setFromObject` gives the studio's
`extractSceneInfo`, up to rotation (a turned box is measured by its corners,
so never smaller). No vertex is read, so a Draco-compressed mesh measures the
same and the size of a model's geometry costs nothing.

The file is whatever an account sent, so the work is bounded (see the limits
below). Past them the answer is None, as for any file that does not say.
"""
from __future__ import annotations

import json
import struct

import numpy as np

_JSON_CHUNK = 0x4E4F534A

# A step is a node entered or a primitive measured: many nodes may draw one mesh, so
# counting nodes alone would leave nodes × primitives open. The largest model we ship
# takes 151 steps; 20 000 is several thousand separate meshes, more draw calls than a
# phone can show in the studio, and measures in about 0.1 s.
_MAX_STEPS = 20_000
# json.loads keeps the GIL from start to end, so a thread does not spare the event loop:
# ~0.1 s for 8 MB, and a hundred megabytes of JSON become gigabytes of objects. The
# models we ship have at most 46 KB (170–540 bytes a step).
_MAX_JSON_BYTES = 8 * 1024 * 1024


def _gltf_json(data: bytes) -> dict | None:
    if len(data) < 20 or data[:4] != b"glTF":
        return None
    length, kind = struct.unpack_from("<II", data, 12)
    if kind != _JSON_CHUNK or length > _MAX_JSON_BYTES or 20 + length > len(data):
        return None
    return json.loads(data[20:20 + length])


def _numbers(values: list) -> list[float]:
    """*values* as floats; TypeError when one is not a number. Text would be read again
    at every step that uses it, and `*` with an integer repeats it into gigabytes."""
    if not all(type(v) in (int, float) for v in values):
        raise TypeError("not a number")
    return [float(v) for v in values]


def _local(node: dict) -> np.ndarray:
    if "matrix" in node:
        return np.array(node["matrix"], dtype=float).reshape(4, 4).T  # glTF is column-major
    x, y, z, w = _numbers(node.get("rotation", (0, 0, 0, 1)))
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
    does not say (not a GLB, no scene, no positions with min/max, nodes that are
    not the tree glTF requires) or would take too long to read (the limits above).

    Takes up to a few tenths of a second: call it in a thread from async code."""
    try:
        gltf = _gltf_json(data)
        if not gltf:
            return None
        nodes = gltf.get("nodes", [])
        meshes = gltf.get("meshes", [])
        accessors = gltf.get("accessors", [])
        scenes = gltf.get("scenes", [])
        if not scenes:  # three.js has nothing to draw from it either
            return None
        corners: list[np.ndarray] = []
        entered: set[int] = set()
        steps = 0
        stack = [(scenes[gltf.get("scene", 0)]["nodes"], np.eye(4))]
        while stack:
            siblings, parent = stack.pop()
            steps += len(siblings)
            if steps > _MAX_STEPS:
                return None
            for i in siblings:
                if i in entered:  # a second parent or a cycle: work could double at every level
                    return None
                entered.add(i)
                node = nodes[i]
                world = parent @ _local(node)
                if "mesh" in node:
                    primitives = meshes[node["mesh"]].get("primitives", [])
                    steps += len(primitives)
                    if steps > _MAX_STEPS:
                        return None
                    for prim in primitives:
                        acc = accessors[prim["attributes"]["POSITION"]]
                        lo, hi = _numbers(acc["min"][:3]), _numbers(acc["max"][:3])
                        box = np.array([[x, y, z, 1] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])], dtype=float)
                        corners.append((box @ world.T)[:, :3])
                stack.append((node.get("children", []), world))
        if not corners:
            return None
        pts = np.vstack(corners)
        extent = float((pts.max(axis=0) - pts.min(axis=0)).max())
        return extent if np.isfinite(extent) else None
    except (ValueError, LookupError, TypeError, AttributeError, OverflowError, RecursionError, struct.error):
        return None
