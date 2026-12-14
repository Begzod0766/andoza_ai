import type { PlumbingPoint, RoomGeometry, TowelRail, TowelRailSize } from '@/store/types'
import { roomModel } from '@/lib/aiDesignLayout'
import { pipeRunM, wallWalk } from '@/lib/plumbingRuns'
import { resolveElementPositions } from '@/lib/wallPositions'

/**
 * A water-heated towel rail hung on a wall (spec 2026-11-10). It is a record in the room's
 * `towelRails`, not furniture; its two hot water points are worked out from it here and, by the same
 * rule, in backend app/services/towel_rail.py (both pinned by __tests__/fixtures/towelRailPoints.json).
 */

export const TOWEL_RAIL_W_MM = 500
export const TOWEL_RAIL_H_MM = 800
/** The sizes a rail comes in, width × height mm (2026-11-15); a rail with none is 500x800. */
export const RAIL_SIZES: readonly TowelRailSize[] = ['500x500', '500x600', '500x800', '600x800', '600x1000']

/** A rail's width and height, mm: its size, else (absent or unknown) 500 × 800. */
export function railSize(rail: TowelRail): { w: number; h: number } {
  const s = rail.size && RAIL_SIZES.includes(rail.size) ? rail.size : '500x800'
  const [w, h] = s.split('x').map(Number)
  return { w, h }
}

/** Half a rail's width: what it keeps clear of the wall's ends, openings and machines. */
export const railHalf = (rail: TowelRail) => railSize(rail).w / 2

/** A new rail's bottom edge above the floor. */
export const TOWEL_RAIL_HEIGHT_MM = 1000
/** A new rail's centre from the riser, along the wall. */
export const TOWEL_RAIL_RISER_GAP_MM = 600

/** The feed (at the rail's start-side corner) and the return (at the other), kept inside the wall. */
export function towelRailPoints(rail: TowelRail, wallLengthMm: number): PlumbingPoint[] {
  const at = (offset: number) => Math.round(Math.min(wallLengthMm, Math.max(0, rail.positionMm + offset)))
  const point = (end: 'feed' | 'return', offset: number): PlumbingPoint => ({
    id: `${rail.id}:${end}`, kind: 'hot', diameterMm: 20, wallId: rail.wallId,
    positionMm: at(offset), heightMm: rail.heightMm, railId: rail.id,
  })
  const half = railHalf(rail)
  return [point('feed', -half), point('return', half)]
}

/** A rail's chrome, until the user picks a shop rail of another colour. */
export const RAIL_CHROME = '#C9CDD2'

/** The colour a rail is drawn in (2026-12-14): the shop rail picked for its kind (designState.railColors), else chrome. */
export function railColour(rail: TowelRail, colours: { water?: string; electric?: string } | undefined): string {
  const c = colours?.[isElectricRail(rail) ? 'electric' : 'water']
  return c && /^#[0-9A-Fa-f]{6}$/.test(c) ? c : RAIL_CHROME
}

/** An electric rail (2026-11-14): `kind` exactly 'electric'; anything else is heated by water. */
export function isElectricRail(rail: TowelRail): boolean {
  return rail.kind === 'electric'
}

/** The points of every water-heated rail on a wall the room has; a rail on a wall that is gone, or an
 * electric one, brings none. */
export function railPoints(rails: readonly TowelRail[], geometry: RoomGeometry): PlumbingPoint[] {
  if (rails.length === 0) return []
  const lengthMm = new Map(wallWalk(geometry).map((w) => [w.id, w.lengthM * 1000]))
  return rails.flatMap((rail) => {
    if (isElectricRail(rail)) return []
    const length = lengthMm.get(rail.wallId)
    return length == null ? [] : towelRailPoints(rail, length)
  })
}

// ─── Where a rail may hang ───────────────────────────────────────────────────

const HALF = TOWEL_RAIL_W_MM / 2
/** A door's architrave beside its opening, mm (the 3D's WallComponents ARCH_W, 0.07 m). */
export const DOOR_ARCHITRAVE_MM = 70

/**
 * Where on a wall a rail's centre may sit, as [from, to] spans in mm along the wall walk: the wall
 * less half a rail at each end, less every door and window widened by half a rail each side.
 */
/**
 * The doors and windows on a wall as [from, to] along the wall walk, mm, as the room draws them: a door
 * with its architrave (DOOR_ARCHITRAVE_MM a side), a window with its frame inside the opening.
 */
export function openingSpans(geometry: RoomGeometry, wallId: string, doorsOnly = false): Array<[number, number]> {
  const walk = wallWalk(geometry).find((w) => w.id === wallId)
  const own = roomModel(geometry).walls.find((w) => w.id === wallId)
  const wall = geometry.walls.find((w) => w.id === wallId)
  if (!walk || !own || !wall) return []
  const length = walk.lengthM * 1000
  // An opening is measured from the wall's own start; the walk may run the other way.
  const forward = walk.dirX * own.dirX + walk.dirZ * own.dirZ > 0
  // Where the room draws each opening: one just added has no place of its own yet (lib/wallPositions).
  return resolveElementPositions(wall.elements, wall.length)
    .filter((e) => Number.isFinite(e.position) && e.width > 0 && (!doorsOnly || e.type === 'eshik'))
    // A door's architrave stands this far past its opening on each side (mobile QA 2026-11-16: a rail hung
    // over it); a window's frame stays inside its opening.
    .map((e) => ({ from: e.position - (e.type === 'eshik' ? DOOR_ARCHITRAVE_MM : 0), to: e.position + e.width + (e.type === 'eshik' ? DOOR_ARCHITRAVE_MM : 0) }))
    .map(({ from, to }): [number, number] => (forward ? [from, to] : [length - to, length - from]))
}

/**
 * Where on a wall a rail's centre may sit, as [from, to] spans in mm along the wall walk: the wall
 * less half a rail at each end, less every door and window widened by half a rail each side.
 */
export function freeSpans(geometry: RoomGeometry, wallId: string, halfMm: number = HALF): Array<[number, number]> {
  const walk = wallWalk(geometry).find((w) => w.id === wallId)
  if (!walk || !geometry.walls.some((w) => w.id === wallId)) return []
  const length = walk.lengthM * 1000
  const blocked = openingSpans(geometry, wallId)
    .map(([a, b]): [number, number] => [a - halfMm, b + halfMm])
    .sort((p, q) => p[0] - q[0])
  const spans: Array<[number, number]> = []
  let from = halfMm
  const end = length - halfMm
  for (const [a, b] of blocked) {
    if (a > from) spans.push([from, Math.min(a, end)])
    from = Math.max(from, b)
  }
  if (from <= end) spans.push([from, end])
  return spans.filter(([lo, hi]) => hi >= lo).map(([lo, hi]) => [Math.round(lo), Math.round(hi)])
}

/** Something else on a wall to keep clear of: a towel rail, a washing machine, the riser. */
export interface WallTaken { wallId: string; positionMm: number; halfMm: number }

/** `spans` on `wallId` less each of `others` there, widened by its own half and by `halfMm`. */
export function cutSpans(spans: Array<[number, number]>, wallId: string, others: readonly WallTaken[], halfMm: number): Array<[number, number]> {
  for (const o of others) {
    if (o.wallId !== wallId) continue
    const a = o.positionMm - o.halfMm - halfMm
    const b = o.positionMm + o.halfMm + halfMm
    spans = spans.flatMap(([lo, hi]): Array<[number, number]> => {
      if (b <= lo || a >= hi) return [[lo, hi]]
      const out: Array<[number, number]> = []
      if (a > lo) out.push([lo, Math.round(a)])
      if (b < hi) out.push([Math.round(b), hi])
      return out
    })
  }
  return spans
}

/**
 * The free place on the wall nearest to `positionMm`, or null when the wall has none. With
 * `stayNearMm` (where a rail being dragged is now) only the free stretch that holds it is looked at,
 * so a drag stops at a door's edge instead of jumping to its far side (mobile QA 2026-11-11 #3).
 * A rail keeps clear of `others` too: the washing machines (2026-11-14). Null when the wall has no free
 * place, or (dragged out of a taken stretch) none the way it is dragged.
 */
export function nearestFree(geometry: RoomGeometry, wallId: string, positionMm: number, stayNearMm?: number, others: readonly WallTaken[] = [], halfMm: number = HALF): number | null {
  let best: number | null = null
  const all = cutSpans(freeSpans(geometry, wallId, halfMm), wallId, others, halfMm)
  const home = stayNearMm == null ? undefined : all.find(([lo, hi]) => stayNearMm >= lo && stayNearMm <= hi)
  // Dragged out of a taken stretch it stood in (mobile QA 2026-11-21, #367: a rail saved over a basin): it leaves
  // the way it is dragged, not to whichever free end is nearest, which could be behind it.
  const way = !home && stayNearMm != null ? Math.sign(positionMm - stayNearMm) : 0
  for (const [lo, hi] of home ? [home] : all) {
    const at = Math.min(hi, Math.max(lo, Math.round(positionMm)))
    if (way && (at - stayNearMm!) * way < 0) continue
    if (best == null || Math.abs(at - positionMm) < Math.abs(best - positionMm)) best = at
  }
  // Nothing free that way: null, so the rail stays (QA #380). Falling back to the nearest free place anywhere
  // sent a rail dragged left off a basin to the wall's far right end, the only free stretch (221 sm).
  return best
}

/**
 * Where a new rail goes: on the riser's wall, 600 mm from the riser towards the room, or the nearest
 * free place to that; when that wall has none, the free place on another wall with the shortest pipe
 * run to the riser (the wall that meets the riser's corner, not just the next one round). Null when
 * no wall can take a rail. It keeps clear of `others` (the washing machines).
 */
export function placeTowelRail(geometry: RoomGeometry, riser: { wallId: string; positionMm: number }, others: readonly WallTaken[] = []): { wallId: string; positionMm: number } | null {
  const walk = wallWalk(geometry)
  const home = walk.find((w) => w.id === riser.wallId)
  if (!home) return null
  const length = home.lengthM * 1000
  const want = riser.positionMm <= length / 2 ? riser.positionMm + TOWEL_RAIL_RISER_GAP_MM : riser.positionMm - TOWEL_RAIL_RISER_GAP_MM
  const onHome = nearestFree(geometry, home.id, want, undefined, others)
  if (onHome != null) return { wallId: home.id, positionMm: onHome }
  let best: { wallId: string; positionMm: number; run: number } | null = null
  for (const w of walk) {
    // On each free stretch the nearest place to the riser is one of its two ends.
    for (const span of cutSpans(freeSpans(geometry, w.id), w.id, others, HALF)) for (const positionMm of span) {
      const run = pipeRunM(geometry, { wallId: w.id, positionMm, heightMm: 0 }, riser)
      if (!best || run < best.run - 1e-9) best = { wallId: w.id, positionMm, run }
    }
  }
  return best && { wallId: best.wallId, positionMm: best.positionMm }
}

/**
 * The rails a room can still hold after its shape changed: one whose wall is gone, or has no free
 * place left, is dropped; one now past a wall's end or in an opening is moved to the nearest free
 * place. The same list when nothing changed.
 */
export function keepRails(rails: readonly TowelRail[], geometry: RoomGeometry): TowelRail[] {
  let changed = false
  const out: TowelRail[] = []
  for (const rail of rails) {
    const at = nearestFree(geometry, rail.wallId, rail.positionMm, undefined, [], railHalf(rail))
    if (at == null) { changed = true; continue }
    if (at !== rail.positionMm) changed = true
    out.push(at === rail.positionMm ? rail : { ...rail, positionMm: at })
  }
  return changed ? out : (rails as TowelRail[])
}

/** The room's own points with each rail's two after them; the same list when there are no rails. */
export function withRailPoints(points: PlumbingPoint[], rails: readonly TowelRail[], geometry: RoomGeometry): PlumbingPoint[] {
  const extra = railPoints(rails, geometry)
  return extra.length ? [...points, ...extra] : points
}

/** Rails read from a saved room: anything that is not a sound rail is left out; a kind that is
 * neither water nor electric is dropped, so the rail reads as heated by water. */
export function saneRails(saved: unknown): TowelRail[] {
  if (!Array.isArray(saved)) return []
  return saved
    .filter((r): r is TowelRail =>
      !!r && typeof r === 'object' && typeof r.id === 'string' && r.id !== '' && typeof r.wallId === 'string'
      && Number.isFinite(r.positionMm) && Number.isFinite(r.heightMm))
    .map((r) => {
      let out: TowelRail = r
      if (!(r.kind === undefined || r.kind === 'water' || r.kind === 'electric')) {
        const { kind: _bad, ...rest } = out
        out = rest
      }
      if (out.size !== undefined && !RAIL_SIZES.includes(out.size)) {
        const { size: _bad, ...rest } = out
        out = rest
      }
      return out
    })
}
