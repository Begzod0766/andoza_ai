/**
 * Door type, hinge side and swing — the API's words and the studio's.
 *
 * The mobile AR scanner (andoza_ai_mobile #112) says which jamb a door is hung
 * on as `start` / `end`: the jamb nearer `vertices[i]` (the wall's position-0
 * end) or nearer `vertices[i + 1]`. That is the only way to say it that does
 * not depend on where you stand or on which way the outline winds, and an
 * ARCore outline can wind either way.
 *
 * The studio says `left` / `right` instead — as seen from INSIDE the room,
 * facing the wall. `DoorLeaves` hangs a `left` leaf at local `x = −w/2` of the
 * wall's frame, whose local +Z points into the room. So which end of the wall
 * is "left" depends on how that frame is turned relative to the position axis,
 * and that is the one thing this module works out.
 *
 * For a polygon wall `wallDefsFromVertices` turns the frame by
 * `ry = atan2(nx, nz)` with `n = windingSign · (−dz, dx) / L` the inward
 * normal, so local +X is `(cos ry, −sin ry) = (nz, −nx) = windingSign · (dx, dz) / L`:
 * the frame's +X runs WITH the position axis on a counter-clockwise outline
 * (signed area ≥ 0 in x/z), and AGAINST it on a clockwise one. Local −X, the
 * left jamb, is therefore the start corner on a CCW outline and the end corner
 * on a CW one.
 *
 * The legacy A/B/C/D rectangle is drawn from fixed frames (`wallFrames` in
 * DoorLeaves): A and B face the position axis the same way (start = left), C
 * and D the other (start = right).
 */
import type { WallElement } from '@/store/types'

export const DOOR_KINDS = ['opening', 'hinged', 'double_hinged', 'sliding', 'double_sliding'] as const
export type DoorKind = (typeof DOOR_KINDS)[number]
export type DoorSwing = 'in' | 'out' | 'both'
export type ApiHinge = 'start' | 'end'

export function isDoorKind(v: unknown): v is DoorKind {
  return typeof v === 'string' && (DOOR_KINDS as readonly string[]).includes(v)
}

export function isDoorSwing(v: unknown): v is DoorSwing {
  return v === 'in' || v === 'out' || v === 'both'
}

/** Same rule as `rendersAsAbcdRectangle` (lib/borrowedOpenings), repeated
 *  here so the API boundary does not pull in the flat-layout module. */
function isAbcdRectangle(wallIds: string[]): boolean {
  return wallIds.length === 4 && ['A', 'B', 'C', 'D'].every((id, i) => wallIds[i] === id)
}

/**
 * Whether the wall's position-0 end (`vertices[i]`) is on the LEFT of someone
 * standing in the room facing that wall — i.e. whether API `hinge: 'start'`
 * is the studio's `'left'`.
 */
export function wallStartIsLeft(
  geometry: { walls: ReadonlyArray<{ id: string }>; vertices?: [number, number][] | null },
  wallId: string,
): boolean {
  const ids = geometry.walls.map((w) => w.id)
  if (isAbcdRectangle(ids) || !geometry.vertices || geometry.vertices.length < 3) {
    // Fixed frames. Unknown ids on a vertex-less room have no frame at all;
    // `true` is as good as anything there.
    return wallId !== 'C' && wallId !== 'D'
  }
  const v = geometry.vertices
  let signedArea = 0
  for (let i = 0; i < v.length; i++) {
    const [x1, z1] = v[i]
    const [x2, z2] = v[(i + 1) % v.length]
    signedArea += x1 * z2 - x2 * z1
  }
  // Same `>= 0` tie-break as wallDefsFromVertices' windingSign.
  return signedArea >= 0
}

export function apiHingeToStore(hinge: ApiHinge, startIsLeft: boolean): 'left' | 'right' {
  return (hinge === 'start') === startIsLeft ? 'left' : 'right'
}

export function storeHingeToApi(hinge: 'left' | 'right', startIsLeft: boolean): ApiHinge {
  return (hinge === 'left') === startIsLeft ? 'start' : 'end'
}

/**
 * How far a leaf stands open, in degrees, signed the way `DoorLeaves` turns
 * it: positive into the room, negative out of it.
 *
 * `openAngle` is how far the user opened it; `swing` says which way it goes.
 * A double-acting door (`both`) is drawn opening into the room — the side the
 * room's owner stands on, and the side the scan was taken from. `openAngle`
 * may itself be negative on a neighbour's borrowed copy (lib/borrowedOpenings
 * turns it round to describe the same door from the other face), so it is
 * negated rather than forced to a sign.
 */
export function signedOpenAngle(el: Pick<WallElement, 'openAngle' | 'swing'>): number {
  const a = el.openAngle ?? 0
  return el.swing === 'out' ? -a : a
}

/** What hangs in the doorway. Old doors carry no kind: one hinged leaf. */
export function doorKindOf(el: Pick<WallElement, 'doorKind'>): DoorKind {
  return el.doorKind ?? 'hinged'
}

/** Full travel of a sliding panel, or the hinge limit in degrees. */
export const MAX_SWING = 110
