import * as THREE from "three";
import { wallDefsFromVertices } from "@/lib/wallDefsFromVertices";

/**
 * Where the Studio tour's hand points in the 3D view: a spot on a wall («Devor yoki polga bosing»)
 * or on the floor («Polni bosing → Mebel»), worked out from the room and the camera rather than
 * a fixed height of the view.
 *
 * The hand used to sit 30% (wall) and 78% (floor) of the way down the view. That only holds while
 * the room fills the view, as a rectangle seen from its corner does. A scanned room is turned
 * however the phone stood (prod ac3dbc02: ~34°), so the corner camera sees it face on, from as far
 * back as its turned bounding box asks, and the room sits small in the lower half: the hand pointed
 * at the sky above it and at the ground below it (owner's phone, 2026-12-15).
 */
export type TourHandSpotKind = "wall" | "floor";

export type TourHandRoom = {
  /** The room's outline, `[x, z]` millimetres (`geometry.vertices`). */
  vertices: readonly (readonly [number, number])[];
  /** `geometry.walls` ids, in the outline's order. */
  wallIds: readonly string[];
  heightM: number;
};

/** A spot this close to an edge of the view counts as off it: the hand would be cut. */
const EDGE_PX = 24;
/** How far up a wall the hand points: its upper half, clear of most furniture. */
const WALL_HEIGHT_SHARE = 0.6;
/** How far from the middle of the floor towards its near edge (as the camera sees it). */
const FLOOR_NEAR_SHARE = 0.45;

type Screen = { x: number; y: number };

function onView(p: THREE.Vector3, camera: THREE.Camera, view: { width: number; height: number }): Screen | null {
  const v = p.clone().project(camera);
  // Behind the camera (or past its far plane): the projection mirrors it back onto the view.
  if (!(v.z > -1 && v.z < 1)) return null;
  const x = ((v.x + 1) / 2) * view.width;
  const y = ((1 - v.y) / 2) * view.height;
  if (x < EDGE_PX || y < EDGE_PX || x > view.width - EDGE_PX || y > view.height - EDGE_PX) return null;
  return { x, y };
}

/** The outline in the scene's frame: metres, centred on the vertex average (NWallRoomShell's). */
function centred(vertices: TourHandRoom["vertices"]): [number, number][] {
  const n = vertices.length;
  const cx = vertices.reduce((s, [x]) => s + x, 0) / n / 1000;
  const cz = vertices.reduce((s, [, z]) => s + z, 0) / n / 1000;
  return vertices.map(([x, z]) => [x / 1000 - cx, z / 1000 - cz]);
}

/** How far along the ray from `o` in direction `d` it leaves the outline (the nearest edge it crosses). */
function exitDistance(poly: [number, number][], o: [number, number], d: [number, number]): number | null {
  let best: number | null = null;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const ex = bx - ax, ez = bz - az;
    const den = d[0] * ez - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - o[0]) * ez - (az - o[1]) * ex) / den;
    const u = ((ax - o[0]) * d[1] - (az - o[1]) * d[0]) / den;
    if (t > 1e-6 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
  }
  return best;
}

/**
 * The screen spot (px from the view's top left) the hand should point at, or null when the room
 * has no outline or no spot of that kind is in view (the page then keeps its fixed fallback).
 * `camera` must have its matrices up to date.
 */
export function tourHandSpot(
  kind: TourHandSpotKind,
  room: TourHandRoom,
  camera: THREE.Camera,
  view: { width: number; height: number },
): Screen | null {
  if (room.vertices.length < 3 || view.width <= 0 || view.height <= 0) return null;
  const cam = camera.position;

  if (kind === "wall") {
    const walls = Object.values(wallDefsFromVertices(room.vertices as [number, number][], [...room.wallIds]));
    // The walls whose inner face the camera sees, the one it looks at most squarely (and the
    // longest) first: the far wall of a room seen face on, one of the two far walls from a corner.
    const ranked = walls
      .map((w) => {
        const tx = cam.x - w.midX, tz = cam.z - w.midZ;
        const facing = (w.normal.x * tx + w.normal.z * tz) / (Math.hypot(tx, tz) || 1);
        return { w, score: facing * w.length, facing };
      })
      .filter((c) => c.facing > 0.05)
      .sort((a, b) => b.score - a.score);
    const y = room.heightM * WALL_HEIGHT_SHARE;
    for (const { w } of ranked) {
      // Its middle, else a quarter either way (a wall cut by the view's edge).
      for (const along of [0, -0.25, 0.25]) {
        const p = new THREE.Vector3(w.midX + w.dirX * w.length * along, y, w.midZ + w.dirZ * w.length * along);
        const s = onView(p, camera, view);
        if (s) return s;
      }
    }
    return null;
  }

  const poly = centred(room.vertices);
  const toCam: [number, number] = [cam.x, cam.z];
  const len = Math.hypot(toCam[0], toCam[1]);
  const tries: THREE.Vector3[] = [];
  if (len > 1e-6) {
    const d: [number, number] = [toCam[0] / len, toCam[1] / len];
    const t = exitDistance(poly, [0, 0], d);
    if (t !== null) tries.push(new THREE.Vector3(d[0] * t * FLOOR_NEAR_SHARE, 0, d[1] * t * FLOOR_NEAR_SHARE));
  }
  tries.push(new THREE.Vector3(0, 0, 0));
  for (const p of tries) {
    const s = onView(p, camera, view);
    if (s) return s;
  }
  return null;
}
