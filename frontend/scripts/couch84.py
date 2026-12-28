"""Rebuild the built-in three-seat couch. Requires Python 3 and NumPy.

Run python3 scripts/couch84.py from frontend. The existing GLB is the source
for the original three JPEGs and named materials. Never reorder the two
primitives. Their child indices identify hidden parts in saved projects.
"""
import json
from pathlib import Path
import struct

import numpy as np

MODEL = Path(__file__).resolve().parents[1] / 'public/models/couch_84.glb'


def grid(h, w):
    """Winding follows first grid axis cross second grid axis."""
    a = np.arange(h * w).reshape(h, w)[:-1, :-1].ravel()
    return (a[:, None] + [0, w, 1, 1, w, w + 1]).reshape(-1, 3)


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def axis(half, radius, steps, bevel_steps):
    # Denser samples on the rounded edges, even spacing across the panels.
    bevel = half - radius + radius * np.tan(np.linspace(0, np.pi / 4, bevel_steps + 1)[1:])
    return np.r_[-bevel[::-1], np.linspace(radius - half, half - radius, steps + 1), bevel]


def panel(center, spans, radius, steps, part):
    half = np.array(spans) / 2
    axes = [axis(h, radius, n, 1 if part == 'foot' else 3) for h, n in zip(half, steps)]
    positions, texcoords, triangles = [], [], []
    for dim in range(3):
        i, j = (dim + 1) % 3, (dim + 2) % 3
        s, t = np.meshgrid(axes[i], axes[j], indexing='ij')
        for sign in [-1, 1]:
            points = np.empty((s.size, 3))
            points[:, dim] = half[dim] * sign
            points[:, i], points[:, j] = s.ravel(), t.ravel()
            tri = grid(*s.shape) + sum(len(p) for p in positions)
            triangles.append(tri if sign > 0 else tri[:, ::-1])
            positions.append(points)
            # Keep the weave scale consistent across panels of different sizes.
            uv = points[:, [2 if dim == 0 else 0, 2 if dim == 1 else 1]]
            texcoords.append(uv / [0.52, -0.43] + [0.5 + center[0], 0.5 + center[1]])

    box = np.vstack(positions)
    indices = np.vstack(triangles)
    core = np.clip(box, -half + radius, half - radius)
    p = core + radius * unit(box - core)
    x, y, z = (box / half).T
    shade = np.ones(len(p))
    # Fine contact darkening stays in vertex colours so named tints still work.
    if part == 'seat':
        p[:, 1] += 0.020 * np.maximum(y, 0) * (1 - x*x) * (1 - z*z)
        p[:, 2] += 0.007 * np.maximum(z, 0) * (1 - x*x) * (1 - y*y)
        shade *= 1 - 0.34 * x**12 - 0.17 * np.maximum(-z, 0)**4
    elif part == 'back':
        face = np.maximum(z, 0)
        puff = 0.031 * (1 - x*x) * (1 - y*y)
        # Two shallow pulls in the padded front of each loose cushion.
        pull = np.exp(-((abs(x) - 0.436)**2 + y*y * 0.55) / 0.014)
        p[:, 2] += face * (puff - 0.022 * pull)
        p[:, 1] += 0.010 * np.maximum(y, 0) * (1 - x*x) * (1 - z*z)
        shade *= 1 - 0.34 * x**12 - 0.19 * face * pull - 0.25 * np.maximum(-y, 0)**3
        p[:, 2] -= 0.107 * p[:, 1] / spans[1]
    elif part == 'arm':
        p[:, 1] += np.maximum(y, 0) * (0.014 * (1 - x*x) - 0.021 * z)
        shade *= 1 - 0.27 * np.maximum(-x * np.sign(center[0]), 0) * np.minimum(1, 1 - y)
    elif part == 'foot':
        p[:, [0, 2]] *= (0.82 + 0.18 * y[:, None])
        p[:, [0, 2]] -= np.sign(np.array(center)[[0, 2]]) * p[:, [1]] * 0.20
        shade *= 0.52 + 0.12 * (1 - y*y)
    elif part == 'base':
        shade *= 0.81 - 0.24 * np.maximum(y, 0)**3
    else:
        shade *= 0.85

    # Smooth the bevels across the split UV seams without welding UVs.
    _, keys = np.unique(np.round(box, 8), axis=0, return_inverse=True)
    keys = keys.ravel()
    a, b, c = p[indices].transpose(1, 0, 2)
    face_normals = unit(np.cross(b - a, c - a))
    normals = np.zeros((keys.max() + 1, 3))
    np.add.at(normals, keys[indices.ravel()], face_normals.repeat(3, axis=0))
    colors = np.full((len(p), 4), 255, dtype='u1')
    colors[:, :3] = np.round(shade[:, None] * 255)
    return p + center, unit(normals)[keys], np.vstack(texcoords), colors, indices


def welt(panel_mesh, plane, at):
    # Trace the actual deformed panel outline. Recess the cotton cord into
    # the cushion so the exposed stitching stays inside its footprint.
    pos, normal, *_ = panel_mesh
    section = pos[:, plane]
    if plane == 2:
        section = section + .107 * (pos[:, 1] - .596) / .388
    ring = np.flatnonzero(np.isclose(section, at, rtol=0, atol=1e-6))
    ring = ring[np.unique(pos[ring], axis=0, return_index=True)[1]]
    x, y = np.delete(pos[ring] - pos[ring].mean(0), plane, axis=1).T
    ring = ring[np.argsort(np.arctan2(y, x))]
    edge = pos[ring]
    tangent = unit(np.roll(edge, -1, axis=0) - np.roll(edge, 1, axis=0))
    side = unit(np.cross(normal[ring], tangent))
    outward = np.cross(tangent, side)
    a = np.linspace(0, np.pi*2, 7)[None, :, None]
    normals = np.cos(a) * outward[:, None] + np.sin(a) * side[:, None]
    pts = (edge - .0018 * outward)[:, None] + .00285 * normals
    distance = np.cumsum(np.r_[0, np.linalg.norm(np.diff(edge, axis=0), axis=1)])
    u, v = np.meshgrid(distance / .52, np.linspace(0, .035, 7), indexing='ij')
    colors = np.full((u.size, 4), 255, dtype='u1')
    colors[:, :3] = 173
    return (pts.reshape(-1, 3), normals.reshape(-1, 3), np.c_[u.ravel(), v.ravel()],
            colors, grid(len(edge) + 1, 7) % u.size)


def sofa():
    fabric = [
        panel((0, .200, -.006), (1.835, .18, .842), .037, (6, 1, 4), 'base'),
        panel((0, .411, -.397), (1.820, .602, .106), .035, (6, 3, 1), 'frame'),
    ]
    wood = []
    for side in (-1, 1):
        fabric.append(panel((side*.965, .361, -.010), (.170, .502, .868), .056, (2, 3, 5), 'arm'))
        for end in (-1, 1):
            wood.append(panel((side*.930, .066, end*.334), (.079, .132, .079), .007, (1, 1, 1), 'foot'))
    for x in (-.586, 0, .586):
        fabric.append(panel((x, .361, .083), (.581, .166, .720), .044, (6, 2, 8), 'seat'))
        fabric.append(welt(fabric[-1], 1, .400))
        fabric.append(panel((x, .596, -.237), (.581, .388, .170), .056, (16, 10, 2), 'back'))
        fabric.append(welt(fabric[-1], 2, -.208))
    return fabric, wood


def generate(path):
    src = path.read_bytes()
    n = struct.unpack_from('<I', src, 12)[0]
    model = json.loads(src[20:20+n])
    assert [m['name'] for m in model['materials']] == ['Fabric', 'Wood']
    images = []
    for image in model['images']:
        view = model['bufferViews'][image['bufferView']]
        start = 28 + n + view['byteOffset']
        images.append(src[start:start + view['byteLength']])
    model['asset']['generator'] = 'Andoza couch84.py'
    views, accessors, blob = [], [], bytearray()
    model['bufferViews'], model['accessors'] = views, accessors

    def append(data, target=None):
        blob.extend(bytes(-len(blob) % 4))
        view = dict(buffer=0, byteOffset=len(blob), byteLength=len(data))
        if target:
            view['target'] = target
        views.append(view)
        blob.extend(data)
        return len(views) - 1

    primitives = model['meshes'][0]['primitives']
    total = 0
    bounds = []
    for primitive, parts in zip(primitives, sofa()):
        offsets = np.cumsum([0] + [len(piece[0]) for piece in parts])
        assert offsets[-1] < 65536
        triangles = np.vstack([piece[-1] + off for off, piece in zip(offsets, parts)])
        total += len(triangles)
        values = [np.vstack(channel) for channel in zip(*parts)][:4]
        bounds.append(values[0])
        for key, data in zip(['POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0', 'indices'], values + [triangles]):
            index = key == 'indices'
            color = key == 'COLOR_0'
            assert np.isfinite(data).all()
            raw = data.astype('<u2' if index else 'u1' if color else '<f4').tobytes()
            attr = dict(bufferView=append(raw, 34963 if index else 34962),
                        componentType=5123 if index else 5121 if color else 5126,
                        count=data.size if index else len(data),
                        type='SCALAR' if index else 'VEC' + str(data.shape[1]))
            if key == 'POSITION':
                attr.update(min=data.min(0).tolist(), max=data.max(0).tolist())
            if index:
                primitive['indices'] = len(accessors)
            else:
                primitive['attributes'][key] = len(accessors)
            if color:
                attr['normalized'] = True
            accessors.append(attr)
    p = np.vstack(bounds)
    assert np.allclose(p.min(0), [-1.05, 0, -.45]) and np.allclose(p.max(0), [1.05, .8, .45])
    assert total < 25000
    for image, data in zip(model['images'], images):
        image['bufferView'] = append(data)
    model['buffers'] = [dict(byteLength=len(blob))]
    blob.extend(bytes(-len(blob) % 4))
    doc = json.dumps(model, separators=(',', ':')).encode()
    doc += b' ' * (-len(doc) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(doc) + len(blob), len(doc), b'JSON')
    path.write_bytes(header + doc + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
    print(f'{total} triangles. Bounds {p.min(0)} to {p.max(0)}.')


if __name__ == '__main__':
    generate(MODEL)
