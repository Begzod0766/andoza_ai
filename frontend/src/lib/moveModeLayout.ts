/**
 * The geometry of move-rooms mode that is not the moving itself (lib/slideRoom has that): what a
 * press grabs, how long the arrow is, where the room's chip and the «Oraliq» field stand, and
 * where the camera goes. Prod phone QA 2026-12-03 (#457), all approved by the owner:
 *
 *  - a press meant for the arrow grabbed a wall handle nearby, and the bathroom grew 2.0 → 3.1 m
 *    without a word. On a phone the mode moves rooms only — no wall handles — and where the arrow
 *    and a handle both reach (a mouse), the nearer one wins;
 *  - the arrow was short and its middle sat under the room's chip, the «Oraliq» field over the
 *    shared wall: the arrow is longer on a phone and grabs at least 44 pt wide, and the chip and
 *    the field stand off it;
 *  - the mode is worked from above: the view goes top-down over every room when it starts.
 *
 * Pure: metres, the open room's frame, y up.
 */

type Axis = 'x' | 'z'
type Vec3 = [number, number, number]

export interface MoveBox { id: string; cx: number; cz: number; w: number; d: number }
/** A wall handle: where it is, and the axis its wall moves along. */
export interface GrabHandle { key: string; x: number; z: number; axis: Axis }

/** How far either side of the arrow's line, and round a wall handle, a press still grabs, metres —
 *  the least of it; a phone widens it to a finger's width on screen. */
export const GRAB_M = 0.35
/** Half the arrow's grab across, in screen points: 2 × 22 = 44 pt, the smallest touch target. */
export const GRAB_HALF_PT = 22

/** The arrow's half-lengths on a room. Where there is a mouse it stops short of the wall handles,
 *  which sit 0.3 m in from each wall; a phone has none, and the arrow runs most of the wall. */
export function arrowReach(t: MoveBox, phone: boolean): { x: number; z: number } {
  const reach = (len: number) => phone
    ? Math.max(0.5, Math.min(len / 2 - 0.25, len * 0.4))
    : Math.max(0.4, len / 2 - 0.75)
  return { x: reach(t.w), z: reach(t.d) }
}

/** The wall handles move mode offers: none on a phone, where moving is all it does. */
export function moveModeHandles<H>(phone: boolean, handles: H[]): H[] {
  return phone ? [] : handles
}

export type MoveGrab = { kind: 'arrow'; axis: Axis } | { kind: 'handle'; key: string; axis: Axis }

/**
 * What a press at floor point `p` takes hold of: the selected room's arrow or one of its wall
 * handles; null for neither (a tap, or the view being turned). On a small room the arrow's grab
 * runs into the end handles' (prod QA 2026-12-03: a press meant for the arrow resized the room),
 * so when both answer the nearer one wins — distance to the arrow's drawn shaft against distance
 * to the handle's centre (#458). A phone passes no handles at all (`moveModeHandles`).
 */
export function pickMoveGrab(
  p: { x: number; z: number },
  sel: MoveBox | null,
  axis: Axis | null,
  handles: readonly GrabHandle[],
  { grabM = GRAB_M, phone = false }: { grabM?: number; phone?: boolean } = {},
): MoveGrab | null {
  if (!sel) return null
  let handle: GrabHandle | null = null
  let handleDist = Infinity
  for (const h of handles) {
    const dist = Math.hypot(p.x - h.x, p.z - h.z)
    if (dist < GRAB_M && dist < handleDist) { handle = h; handleDist = dist }
  }
  let arrowDist = Infinity
  if (axis) {
    const along = axis === 'x' ? p.x - sel.cx : p.z - sel.cz
    const across = axis === 'x' ? p.z - sel.cz : p.x - sel.cx
    const reach = arrowReach(sel, phone)[axis]
    if (Math.abs(across) < grabM && Math.abs(along) <= reach + Math.max(0.3, grabM)) {
      arrowDist = Math.hypot(Math.max(0, Math.abs(along) - reach), across)
    }
  }
  if (handle && handleDist < arrowDist) return { kind: 'handle', key: handle.key, axis: handle.axis }
  return axis && arrowDist < Infinity ? { kind: 'arrow', axis } : null
}

/**
 * Where the moving room's chip stands, relative to the room's centre: off the arrow (which runs
 * through the centre along the shared wall), across it, on the side away from the neighbour —
 * well clear of a finger-wide grab, still over the room.
 */
export function chipOffset(box: MoveBox, slide: { axis: Axis; neighbour: MoveBox }): { x: number; z: number } {
  const across: Axis = slide.axis === 'x' ? 'z' : 'x'
  const half = (across === 'x' ? box.w : box.d) / 2
  const mine = across === 'x' ? box.cx : box.cz
  const theirs = across === 'x' ? slide.neighbour.cx : slide.neighbour.cz
  const away = theirs > mine ? -1 : 1
  const off = away * Math.max(Math.min(half * 0.6, half - 0.2), 0)
  return across === 'x' ? { x: off, z: 0 } : { x: 0, z: off }
}

/**
 * Where the «Oraliq» field stands across the shared wall: into the neighbour, off the partition
 * the arrow's room is pressed against, so it covers neither the arrow nor the moving room's chip.
 * `towardsNeighbour` is ±1 along the across axis; `neighbourHalf` the neighbour's half-depth that
 * way, which it stays inside.
 */
export function gapFieldAcross(lineAcross: number, towardsNeighbour: 1 | -1, neighbourHalf: number): number {
  return lineAcross + towardsNeighbour * Math.min(0.7, Math.max(neighbourHalf * 0.6, 0.2))
}

/** The orbit's own floor is 0.08 rad off the vertical; a little more keeps the camera clear of it. */
const TOP_POLAR = 0.12
/** Room to spare round the flat: the mode's bar on top, the undo row below, a phone's framing. */
const TOP_MARGIN = 1.4

/**
 * The top-down view of the whole flat for moving rooms: over the middle of the rooms, from almost
 * straight above, far enough up to take every room in (wall tops included), and never past the
 * zoom-out limit. The camera keeps the side the user was looking from, squared to the walls, so
 * the plan does not spin under them.
 */
export function topDownFraming(
  rooms: readonly MoveBox[],
  from: { position: Vec3; target: Vec3 },
  { heightM, fovDeg, aspect, maxDistance }: { heightM: number; fovDeg: number; aspect: number; maxDistance?: number },
): { position: Vec3; target: Vec3 } {
  if (rooms.length === 0) return from
  const minX = Math.min(...rooms.map((r) => r.cx - r.w / 2))
  const maxX = Math.max(...rooms.map((r) => r.cx + r.w / 2))
  const minZ = Math.min(...rooms.map((r) => r.cz - r.d / 2))
  const maxZ = Math.max(...rooms.map((r) => r.cz + r.d / 2))
  const target: Vec3 = [(minX + maxX) / 2, 0, (minZ + maxZ) / 2]

  // The side it was seen from, to the nearest wall direction.
  const vx = from.position[0] - from.target[0]
  const vz = from.position[2] - from.target[2]
  // A long chain running across a phone forces the plan outside its narrow
  // edge at the orbit limit. Put the longer side along the longer screen axis.
  const width = maxX - minX, depth = maxZ - minZ
  const alongX = rooms.length > 2 && Math.max(width, depth) > 2 * Math.min(width, depth)
    ? (width > depth) === (aspect < 1)
    : Math.abs(vx) > Math.abs(vz)
  const dir: [number, number] = alongX ? [vx < 0 ? -1 : 1, 0] : [0, vz < 0 ? -1 : 1]
  // Seen along z, x runs across the screen; along x, z does.
  const across = dir[1] !== 0 ? maxX - minX : maxZ - minZ
  const upDown = dir[1] !== 0 ? maxZ - minZ : maxX - minX

  const tanV = Math.tan((Math.max(fovDeg, 1) * Math.PI) / 360)
  const tanH = tanV * Math.max(aspect, 0.01)
  // The wall tops are nearest the camera, so they are what has to fit; the slight tilt is room
  // the margin covers.
  let dist = heightM + TOP_MARGIN * Math.max(across / 2 / tanH, upDown / 2 / tanV)
  if (maxDistance !== undefined && maxDistance > 0) dist = Math.min(dist, maxDistance)

  const out = dist * Math.sin(TOP_POLAR)
  return {
    target,
    position: [target[0] + dir[0] * out, target[1] + dist * Math.cos(TOP_POLAR), target[2] + dir[1] * out],
  }
}
