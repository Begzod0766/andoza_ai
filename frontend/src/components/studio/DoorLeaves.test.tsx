import { describe, it, expect } from "vitest";
import { wallFramesFromVertices, openingCentre, doorLeafLayout } from "./DoorLeaves";

/**
 * Real production geometry (room 32df8c3b-baa6-496c-905a-15d8d265b804), a
 * LiDAR-scanned 5-wall room. Not one edge is axis-aligned, which is exactly
 * the case the old axis/face/leftAlong approximation got wrong.
 * Vertices are millimetres, as `geometry.vertices` always is.
 */
const VERTS: [number, number][] = [
  [3224.2, 0],
  [7864.9, 3217.2],
  [8268.5, 4499.2],
  [5501.9, 8475.8],
  [0, 4646.6],
];
const IDS = ["w0", "w1", "w2", "w3", "w4"];

/** Same centroid-centring every renderer in this app applies (metres). */
function centred(): [number, number][] {
  const n = VERTS.length;
  const cx = VERTS.reduce((s, [x]) => s + x, 0) / n / 1000;
  const cz = VERTS.reduce((s, [, z]) => s + z, 0) / n / 1000;
  return VERTS.map(([x, z]) => [x / 1000 - cx, z / 1000 - cz]);
}

describe("wallFramesFromVertices", () => {
  const frames = wallFramesFromVertices(VERTS, IDS);
  const pts = centred();

  it("gives one frame per edge, with the edge's true length", () => {
    expect(frames.map((f) => f.id)).toEqual(IDS);
    const expected = [5.65, 1.34, 4.84, 6.70, 5.66];
    frames.forEach((f, i) => expect(f.lengthM).toBeCloseTo(expected[i], 2));
  });

  it("centres each frame on the edge midpoint and aligns it with the edge", () => {
    frames.forEach((f, i) => {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[(i + 1) % pts.length];
      expect(f.cx).toBeCloseTo((x1 + x2) / 2, 6);
      expect(f.cz).toBeCloseTo((z1 + z2) / 2, 6);
      const len = Math.hypot(x2 - x1, z2 - z1);
      expect(f.ux).toBeCloseTo((x2 - x1) / len, 6);
      expect(f.uz).toBeCloseTo((z2 - z1) / len, 6);
      expect(Math.hypot(f.ux, f.uz)).toBeCloseTo(1, 9);
      // Ry(yaw) maps local +X to (cos yaw, 0, -sin yaw); for this
      // counter-clockwise polygon that must be the edge direction itself.
      expect(Math.cos(f.yaw)).toBeCloseTo(f.ux, 6);
      expect(-Math.sin(f.yaw)).toBeCloseTo(f.uz, 6);
      // ...and local +Z, the leaf's "into the room" axis, must point inward:
      // the room is centred on the origin, so that is toward (0, 0).
      const nx = Math.sin(f.yaw);
      const nz = Math.cos(f.yaw);
      expect(nx * -f.cx + nz * -f.cz).toBeGreaterThan(0);
    });
  });
});

describe("openingCentre", () => {
  const frames = wallFramesFromVertices(VERTS, IDS);
  const pts = centred();

  /** Lies on the segment v_i → v_{i+1}, at the opening's fractional position. */
  const expectOnWall = (
    wallIndex: number,
    el: { position: number; width: number },
  ) => {
    const f = frames[wallIndex]!;
    const c = openingCentre(f, el);
    const [x1, z1] = pts[wallIndex];
    const [x2, z2] = pts[(wallIndex + 1) % pts.length];
    const t = (el.position + el.width / 2) / (f.lengthM * 1000);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(1);
    expect(c.x).toBeCloseTo(x1 + (x2 - x1) * t, 6);
    expect(c.z).toBeCloseTo(z1 + (z2 - z1) * t, 6);
    // and therefore exactly on the wall's line: zero perpendicular offset.
    const perp = (c.x - x1) * f.uz - (c.z - z1) * f.ux;
    expect(perp).toBeCloseTo(0, 9);
  };

  // `position` here is millimetres along the wall, which is what roomStore
  // hands this layer: the API stores it as a FRACTION of the wall (0.40 and
  // 0.91 for this room) and the store multiplies it by the wall length.
  it("puts the scanned room's window on wall 2, in its opening", () => {
    expectOnWall(2, { position: 1936, width: 3840 }); // 0.40 x 4.844 m
  });

  it("puts the scanned room's door on wall 3, in its opening", () => {
    expectOnWall(3, { position: 6097, width: 1190 }); // 0.91 x 6.703 m
  });

  it("keeps a 0-position opening at the wall's start vertex", () => {
    const f = frames[0]!;
    const c = openingCentre(f, { position: 0, width: 0 });
    expect(c.x).toBeCloseTo(pts[0][0], 6);
    expect(c.z).toBeCloseTo(pts[0][1], 6);
  });
});

/**
 * What hangs in the doorway, per kind. The swing sign is the leaf group's Y
 * rotation: a leaf extending toward +X (dir 1) moves its free edge into the
 * room (+Z) for a NEGATIVE rotation, so "into the room" is `swingRad * dir < 0`.
 */
describe("doorLeafLayout", () => {
  const W = 0.9;
  const intoRoom = (p: { swingRad: number; dir: 1 | -1 }) => p.swingRad * p.dir < 0;

  it("hangs nothing in a bare opening", () => {
    expect(doorLeafLayout({ doorKind: "opening", openAngle: 45 }, W)).toEqual([]);
  });

  it("keeps an old door (no kind) as one leaf on the left, opening into the room", () => {
    const parts = doorLeafLayout({ openAngle: 30 }, W);
    expect(parts).toHaveLength(1);
    const p = parts[0]!;
    if (p.mode !== "hinge") throw new Error("expected a hinged leaf");
    expect(p.pivotX).toBeLessThan(0);
    expect(p.dir).toBe(1);
    expect(intoRoom(p)).toBe(true);
  });

  it("hangs a hinged leaf on its hinge side and turns it out for swing out", () => {
    const right = doorLeafLayout({ doorKind: "hinged", hinge: "right", openAngle: 30 }, W)[0]!;
    if (right.mode !== "hinge") throw new Error("expected a hinged leaf");
    expect(right.pivotX).toBeGreaterThan(0);
    expect(right.dir).toBe(-1);
    expect(intoRoom(right)).toBe(true);

    const out = doorLeafLayout({ doorKind: "hinged", hinge: "right", swing: "out", openAngle: 30 }, W)[0]!;
    if (out.mode !== "hinge") throw new Error("expected a hinged leaf");
    expect(out.pivotX).toBe(right.pivotX);
    expect(intoRoom(out)).toBe(false);

    const both = doorLeafLayout({ doorKind: "hinged", hinge: "right", swing: "both", openAngle: 30 }, W)[0]!;
    if (both.mode !== "hinge") throw new Error("expected a hinged leaf");
    expect(both.swingRad).toBe(right.swingRad);
  });

  it("hangs two half leaves on a double door, both opening the same way", () => {
    for (const swing of ["in", "out"] as const) {
      const parts = doorLeafLayout({ doorKind: "double_hinged", swing, openAngle: 20 }, W);
      expect(parts).toHaveLength(2);
      const [l, r] = parts;
      if (l!.mode !== "hinge" || r!.mode !== "hinge") throw new Error("expected hinged leaves");
      expect(l!.pivotX).toBeLessThan(0);
      expect(r!.pivotX).toBeGreaterThan(0);
      expect(l!.leafW + r!.leafW).toBeLessThan(W);
      expect(l!.leafW).toBeGreaterThan(W / 2 - 0.02);
      expect(intoRoom(l!)).toBe(swing === "in");
      expect(intoRoom(r!)).toBe(swing === "in");
    }
  });

  it("slides one panel over the opening toward its hinge side", () => {
    const shut = doorLeafLayout({ doorKind: "sliding", hinge: "right" }, W)[0]!;
    if (shut.mode !== "slide") throw new Error("expected a sliding panel");
    expect(shut.x).toBe(0);
    expect(shut.leafW).toBeGreaterThan(W);
    expect(shut.z).toBeGreaterThan(0); // on the room face

    const open = doorLeafLayout({ doorKind: "sliding", hinge: "right", openAngle: 110 }, W)[0]!;
    if (open.mode !== "slide") throw new Error("expected a sliding panel");
    expect(open.x).toBeCloseTo(W, 6);
    const left = doorLeafLayout({ doorKind: "sliding", hinge: "left", openAngle: 55 }, W)[0]!;
    if (left.mode !== "slide") throw new Error("expected a sliding panel");
    expect(left.x).toBeCloseTo(-W / 2, 6);

    const out = doorLeafLayout({ doorKind: "sliding", swing: "out" }, W)[0]!;
    if (out.mode !== "slide") throw new Error("expected a sliding panel");
    expect(out.z).toBeLessThan(0); // on the far face
  });

  it("parts two sliding panels from the middle", () => {
    const shut = doorLeafLayout({ doorKind: "double_sliding" }, W);
    expect(shut).toHaveLength(2);
    const [l, r] = shut;
    if (l!.mode !== "slide" || r!.mode !== "slide") throw new Error("expected sliding panels");
    expect(l!.x).toBeLessThan(0);
    expect(r!.x).toBeGreaterThan(0);
    // Together they cover the opening, overlapping in the middle.
    expect(r!.x - r!.leafW / 2).toBeLessThan(l!.x + l!.leafW / 2);
    expect(l!.z).not.toBe(r!.z);

    const open = doorLeafLayout({ doorKind: "double_sliding", openAngle: 110 }, W);
    expect((open[0] as { x: number }).x).toBeLessThan(l!.x);
    expect((open[1] as { x: number }).x).toBeGreaterThan(r!.x);
  });
});
