/**
 * The camera list's ready views (tester item 6, spec 2026-12-04 6A): «Umumiy», «Old devor»,
 * «Chap devor», «O'ng devor» and «Yuqoridan». Each one only turns the free camera — the user can
 * keep turning it with a finger afterwards. The cameras a picture is taken from (360, 1–4) are a
 * different thing and stay as they are.
 *
 * A room has no front of its own, so the sides are named from the room's opening view (its
 * framing, the view «Umumiy» brings back): the front wall is the one that view faces, left and
 * right are as someone looking that way sees them. They do not move when the user turns the
 * camera, so «Chap devor» is the same wall every time it is pressed.
 */
import { topDownFraming } from "./moveModeLayout";

type Vec3 = [number, number, number];

/** The ready views, in the order the list shows them. */
export const VIEW_CHOICES = ["overview", "front", "left", "right", "top"] as const;
export type ViewChoice = (typeof VIEW_CHOICES)[number];

/** What picking a side needs of a wall (`wallDefsFromVertices` gives these fields). */
export interface SideWall {
  id: string;
  midX: number;
  midZ: number;
  length: number;
  dirX: number;
  dirZ: number;
  /** Into the room. */
  normal: { x: number; z: number };
}

/** Of walls this close to the best direction (cosine), the longest one wins: an L room's stub. */
const SAME_WAY = 0.05;

function bestWall(walls: readonly SideWall[], want: { x: number; z: number }): string | null {
  const scored = walls.map((w) => {
    const n = Math.hypot(w.normal.x, w.normal.z) || 1;
    return { w, s: (w.normal.x * want.x + w.normal.z * want.z) / n };
  });
  const top = Math.max(...scored.map((x) => x.s));
  if (!Number.isFinite(top) || top <= 0) return null;
  const near = scored.filter((x) => x.s >= top - SAME_WAY);
  near.sort((a, b) => b.w.length - a.w.length);
  return near[0].w.id;
}

/**
 * The front, left and right walls as seen from `from` (the opening view). The front wall faces
 * the viewer, so its inward normal points back at them; the left wall's normal points to the
 * viewer's right, the right wall's to their left.
 */
export function pickSideWalls(
  walls: readonly SideWall[],
  from: { position: Vec3; target: Vec3 },
): { front: string | null; left: string | null; right: string | null } {
  const dx = from.target[0] - from.position[0];
  const dz = from.target[2] - from.position[2];
  const len = Math.hypot(dx, dz) || 1;
  const d = { x: dx / len, z: dz / len };
  // three is y-up: looking along d, the viewer's right is d × up.
  const right = { x: -d.z, z: d.x };
  return {
    front: bestWall(walls, { x: -d.x, z: -d.z }),
    left: bestWall(walls, right),
    right: bestWall(walls, { x: -right.x, z: -right.z }),
  };
}

/**
 * «Yuqoridan»: almost straight down on the whole room, high enough to take the wall tops in, kept
 * on the side the room was seen from (the move-rooms top view's own framing, for one room).
 */
export function topViewFraming(
  walls: readonly SideWall[],
  from: { position: Vec3; target: Vec3 },
  opts: { heightM: number; fovDeg: number; aspect: number },
): { position: Vec3; target: Vec3 } | null {
  if (walls.length === 0) return null;
  const xs: number[] = [];
  const zs: number[] = [];
  for (const w of walls) {
    const h = w.length / 2;
    xs.push(w.midX - w.dirX * h, w.midX + w.dirX * h);
    zs.push(w.midZ - w.dirZ * h, w.midZ + w.dirZ * h);
  }
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minZ = Math.min(...zs), maxZ = Math.max(...zs);
  return topDownFraming(
    [{ id: "room", cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, w: maxX - minX, d: maxZ - minZ }],
    from,
    opts,
  );
}
