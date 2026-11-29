import type { DesignState, PlumbingPoint, RoomGeometry } from '@/store/types'
import { roomModel } from '@/lib/aiDesignLayout'
import { wallWalk } from '@/lib/plumbingRuns'
import type { RiserAt } from '@/lib/plumbingRuns'
import { resolveElementPositions } from '@/lib/wallPositions'

/**
 * The room's pipe scheme (spec 2026-11-11): one trunk per pipe kind along the walls, a vertical
 * branch to each point, and the fittings that follow from them. Never saved: the studio works it out
 * here and the estimate in backend app/services/pipe_scheme.py, by the same rule over the same
 * normalised input (both pinned by __tests__/fixtures/pipeScheme.json). Change one, change the other.
 */

/** A water trunk's height above the floor; a drain trunk lies on it. */
export const WATER_TRUNK_MM = 200
/** The hot trunk is drawn this far above the cold one so they do not lie on one another; lengths ignore it. */
const HOT_ABOVE_MM = 50
/** The water trunk's heights: the floor, the default, and high up (2026-11-24). */
export const WATER_TRUNK_HEIGHTS = { floor: 0, default: WATER_TRUNK_MM, high: 1000 } as const
/** With a collector, each further line of a kind is drawn this much above the one before (2026-11-18). */
export const COLLECTOR_STEP_MM = 30
const EPS = 1e-6

export type SchemeKind = 'drain' | 'cold' | 'hot'

export interface SchemePoint { id: string; kind: SchemeKind; diameterMm: 20 | 50 | 110; sMm: number; heightMm: number }

/** A loop position is the distance walked from the start of the first wall, in mm. */
export interface SchemeInput {
  /** Each wall's length in walk order; the loop's perimeter is their sum. */
  wallsMm: number[]
  /** Each door's middle, as a loop position. */
  doorsMm: number[]
  riserMm: number
  points: SchemePoint[]
  /** A collector at the riser with a line to each water point, in place of a trunk with tees (2026-11-18). */
  collector?: boolean
  /** A spot the trunk of a kind should not run through, as a loop position (2026-11-24). */
  avoidMm?: { water?: number; drain?: number }
  /** The water trunk's height; absent: `WATER_TRUNK_MM`. 0 is the floor, where it passes under doors. */
  waterTrunkMm?: number
}

/** What the studio's user asked of the route: a spot per kind to keep clear, and the water trunk's height. */
export interface PipeRoute { avoid?: { water?: RiserAt; drain?: RiserAt }; waterTrunk?: 'floor' | 'high' }

const wellFormed = (v: unknown): v is RiserAt => {
  const r = v as Partial<RiserAt> | null
  return !!r && typeof r.wallId === 'string' && typeof r.positionMm === 'number' && Number.isFinite(r.positionMm)
}

/** The route of a design: only well-formed values are copied. */
export function routeOf(ds: Pick<DesignState, 'pipeAvoid' | 'waterTrunk'>): PipeRoute {
  const out: PipeRoute = {}
  const avoid = ds.pipeAvoid as { water?: unknown; drain?: unknown } | null | undefined
  const a: NonNullable<PipeRoute['avoid']> = {}
  if (avoid && wellFormed(avoid.water)) a.water = { wallId: avoid.water.wallId, positionMm: avoid.water.positionMm }
  if (avoid && wellFormed(avoid.drain)) a.drain = { wallId: avoid.drain.wallId, positionMm: avoid.drain.positionMm }
  if (a.water || a.drain) out.avoid = a
  if (ds.waterTrunk === 'floor' || ds.waterTrunk === 'high') out.waterTrunk = ds.waterTrunk
  return out
}

export interface PipeLength { trunkMm: number; branchMm: number }

export interface PipeScheme {
  pipes: { water_20: PipeLength; drain_50: PipeLength; drain_110: PipeLength }
  fittings: { tee_20: number; elbow_20: number; outlet_20: number; valve_20: number; tee_50: number; elbow_50: number; tee_110_50: number; elbow_110: number }
  /** Where each count comes from, for the estimate's formulas. */
  why: {
    tee_20: { branches: number; riser: number }; elbow_20: { corners: number; ends: number }
    outlet_20: { points: number }; valve_20: { lines: number }
    tee_50: { branches: number }; elbow_50: { corners: number; ends: number }
    tee_110_50: { joins: number }; elbow_110: { toilets: number; corners: number }
  }
  /** One entry per trunk stretch of one diameter: loop positions walked forward (`toMm` may pass the perimeter). */
  lines: Array<{ kind: SchemeKind; diameterMm: number; fromMm: number; toMm: number; heightMm: number }>
  /** One per point, from its trunk's drawn height to the point's. */
  branches: Array<{ pointId: string; kind: SchemeKind; diameterMm: number; sMm: number; fromHeightMm: number; toHeightMm: number }>
  /** How many outlets each collector has (0: none, the tee scheme). */
  collectors: { cold: number; hot: number }
}

const emptyScheme = (): PipeScheme => ({
  pipes: { water_20: { trunkMm: 0, branchMm: 0 }, drain_50: { trunkMm: 0, branchMm: 0 }, drain_110: { trunkMm: 0, branchMm: 0 } },
  fittings: { tee_20: 0, elbow_20: 0, outlet_20: 0, valve_20: 0, tee_50: 0, elbow_50: 0, tee_110_50: 0, elbow_110: 0 },
  why: {
    tee_20: { branches: 0, riser: 0 }, elbow_20: { corners: 0, ends: 0 }, outlet_20: { points: 0 }, valve_20: { lines: 0 },
    tee_50: { branches: 0 }, elbow_50: { corners: 0, ends: 0 }, tee_110_50: { joins: 0 }, elbow_110: { toilets: 0, corners: 0 },
  },
  lines: [],
  branches: [],
  collectors: { cold: 0, hot: 0 },
})

export const EMPTY_SCHEME: PipeScheme = emptyScheme()

interface ArmPoint { point: SchemePoint; dist: number }
interface Trunk {
  /** Loop position the trunk starts at (where the cut ends), its length, and the riser's distance along it. */
  startMm: number; lengthMm: number; riserT: number
  /** The points left of the riser, and right of it (or at it, when the trunk has no other arm). */
  left: ArmPoint[]; right: ArmPoint[]
  /** The room corners the trunk passes, as distances from the riser (negative on the left arm). */
  corners: number[]
}

interface Gap { a: number; len: number; door: boolean }

/**
 * The loop cut into gaps between the distinct positions of the riser and `points` (the rule's steps 2–4):
 * each gap's start, length, and whether it holds one of `doorsMm`.
 */
function gapsOf(input: SchemeInput, perimeter: number, points: readonly SchemePoint[], doorsMm: readonly number[]) {
  const norm = (x: number) => {
    const r = ((x % perimeter) + perimeter) % perimeter
    return perimeter - r < EPS ? 0 : r
  }
  const distinct: number[] = []
  for (const v of [input.riserMm, ...points.map((p) => p.sMm)].map(norm).sort((a, b) => a - b)) {
    if (distinct.length === 0 || v - distinct[distinct.length - 1] > EPS) distinct.push(v)
  }
  const n = distinct.length
  const gaps: Gap[] = []
  for (let i = 0; i < n; i++) {
    const a = distinct[i]
    const len = n === 1 ? perimeter : i < n - 1 ? distinct[i + 1] - a : perimeter - a + distinct[0]
    const door = doorsMm.some((d) => { const f = norm(d - a); return f > EPS && f < len - EPS })
    gaps.push({ a, len, door })
  }
  return { norm, distinct, gaps }
}

/**
 * The gap an avoid spot makes the cut, or -1: the gap holding it strictly inside, unless a door-bearing gap
 * exists and this one has no door (a door is the stronger reason). A spot on a node (a point or the riser) is in no gap.
 */
function avoidGap(gaps: readonly Gap[], norm: (x: number) => number, spotMm: number): number {
  const v = norm(spotMm)
  const anyDoor = gaps.some((g) => g.door)
  const i = gaps.findIndex((g) => { const f = norm(v - g.a); return f > EPS && f < g.len - EPS })
  return i >= 0 && (!anyDoor || gaps[i].door) ? i : -1
}

/**
 * The cut: the largest gap that holds a door, else the largest gap (a tie keeps the first); an avoid spot
 * inside a legal gap makes that gap the cut.
 */
function chooseCut(gaps: readonly Gap[], norm: (x: number) => number, avoidMm: number | undefined): number {
  let cut = 0, cutLen = -1, cutDoor = false
  gaps.forEach(({ len, door }, i) => {
    if ((door && !cutDoor) || (door === cutDoor && len > cutLen + EPS)) { cut = i; cutLen = len; cutDoor = door }
  })
  if (avoidMm !== undefined) {
    const i = avoidGap(gaps, norm, avoidMm)
    if (i >= 0) cut = i
  }
  return cut
}

/**
 * Whether an avoid spot would move a group's trunk (the pipe card's «Boshqa tomondan», 2026-11-24): the same
 * test `trunkOf` applies, over the group's points together (water: cold and hot, which share one spot) and the
 * riser. Water is handed the room's doors unless its trunk lies on the floor; a drain none.
 */
export function avoidIsLegal(input: SchemeInput, group: 'water' | 'drain', spotMm: number): boolean {
  const g = groupGaps(input, group)
  return !!g && Number.isFinite(spotMm) && avoidGap(g.gaps, g.norm, spotMm) >= 0
}

/** The doors a group's trunk may not pass: water's are the room's unless it lies on the floor; a drain's none. */
export function trunkDoors(input: SchemeInput, group: 'water' | 'drain'): readonly number[] {
  return group === 'water' && input.waterTrunkMm !== 0 ? input.doorsMm : []
}

function groupGaps(input: SchemeInput, group: 'water' | 'drain') {
  const perimeter = input.wallsMm.reduce((sum, w) => sum + w, 0)
  const points = input.points.filter((p) => (group === 'drain') === (p.kind === 'drain'))
  if (!(perimeter > 0) || points.length === 0) return null
  return gapsOf(input, perimeter, points, trunkDoors(input, group))
}

/**
 * A legal avoid spot for a tap at `spotMm` (fix round 1, 2026-11-29): the tap itself when it lies in a legal
 * gap; else, for a tap on a node (a point's or the riser's own place, which holds no gap), the spot 1 mm to
 * one side. `towardRiser` (a branch tap) prefers the side whose gap leads from the node to the riser along
 * today's trunk, so the pipe then goes round the other way; otherwise the first legal side, −1 mm first.
 * Null when neither is legal. The returned spot is a loop position, possibly outside [0, perimeter).
 */
export function avoidSpot(input: SchemeInput, group: 'water' | 'drain', spotMm: number, towardRiser: boolean): number | null {
  const g = groupGaps(input, group)
  if (!g || !Number.isFinite(spotMm)) return null
  const { norm, distinct, gaps } = g
  if (avoidGap(gaps, norm, spotMm) >= 0) return spotMm
  const legal = [spotMm - 1, spotMm + 1].filter((s) => avoidGap(gaps, norm, s) >= 0)
  if (legal.length < 2 || !towardRiser) return legal[0] ?? null
  const n = distinct.length
  const k = distinct.findIndex((d) => Math.abs(d - norm(spotMm)) <= EPS)
  const r = distinct.findIndex((d) => Math.abs(d - norm(input.riserMm)) <= EPS)
  if (k < 0 || r < 0 || k === r) return legal[0]
  // Forward from the node the gaps k, k+1, …, r−1 lead to the riser; if today's cut is among them, the riser lies behind.
  const cut = chooseCut(gaps, norm, undefined)
  let behind = false
  for (let i = k; i !== r; i = (i + 1) % n) if (i === cut) behind = true
  return behind ? spotMm - 1 : spotMm + 1
}

/**
 * The trunk that joins the riser to `points`: the loop less its cut (the rule's steps 2–7). `doorsMm` are
 * the doors it may not pass: a water trunk's are the room's; a drain trunk lies on the floor and passes
 * under them (the owner's ruling, 2026-11-11), so it is handed none.
 */
function trunkOf(input: SchemeInput, perimeter: number, points: SchemePoint[], doorsMm: readonly number[], avoidMm?: number): Trunk {
  const { norm, distinct, gaps } = gapsOf(input, perimeter, points, doorsMm)
  const snap = (x: number) => {
    const v = norm(x)
    return distinct.find((d) => Math.abs(v - d) <= EPS) ?? v
  }
  const n = distinct.length
  const cut = chooseCut(gaps, norm, avoidMm)
  const cutLen = gaps[cut].len
  const startMm = distinct[(cut + 1) % n]
  const lengthMm = perimeter - cutLen
  const t = (x: number) => norm(snap(x) - startMm)
  const riserT = t(input.riserMm)
  const left: ArmPoint[] = [], right: ArmPoint[] = [], at: ArmPoint[] = []
  for (const point of points) {
    const d = t(point.sMm) - riserT
    if (d < -EPS) left.push({ point, dist: -d })
    else if (d > EPS) right.push({ point, dist: d })
    else at.push({ point, dist: 0 })
  }
  // Points at the riser's own place join the right arm if it has points, else the left, else they are an arm of their own.
  if (right.length > 0 || left.length === 0) right.unshift(...at)
  else left.unshift(...at)
  // A corner the trunk passes. Not one at the riser itself: each arm leaves the riser along its own wall
  // (the riser's tee turns it), so there is no bend there (review minor 8, 2026-11-11).
  const corners: number[] = []
  let corner = 0
  for (const w of input.wallsMm) {
    const tc = norm(corner - startMm)
    if (corner < perimeter - EPS && tc > EPS && tc < lengthMm - EPS && Math.abs(tc - riserT) > EPS) corners.push(tc - riserT)
    corner += w
  }
  return { startMm, lengthMm, riserT, left, right, corners }
}

const far = (arm: ArmPoint[]) => arm.reduce((m, p) => Math.max(m, p.dist), 0)

/** The scheme of a normalised room: "The rule" of the plan, step by step. */
export function buildScheme(input: SchemeInput): PipeScheme {
  const out = emptyScheme()
  const perimeter = input.wallsMm.reduce((sum, w) => sum + w, 0)
  if (!(perimeter > 0) || input.points.length === 0) return out
  const height = (p: SchemePoint) => Math.max(0, p.heightMm)

  // The height each water point's branch rises from: its trunk's, or with a collector its own line's.
  const fromHeight = new Map<string, number>()
  const trunkMm = input.waterTrunkMm ?? WATER_TRUNK_MM
  // A floor trunk lies on the floor and passes under the doors, like a drain.
  const waterDoors = trunkMm === 0 ? [] : input.doorsMm
  for (const kind of ['cold', 'hot'] as const) {
    const points = input.points.filter((p) => p.kind === kind)
    if (points.length === 0) continue
    const base = kind === 'hot' ? trunkMm + HOT_ABOVE_MM : trunkMm
    out.pipes.water_20.branchMm += Math.round(points.reduce((sum, p) => sum + Math.abs(height(p) - trunkMm), 0))
    out.why.outlet_20.points += points.length
    out.why.valve_20.lines += 1
    if (input.collector) {
      // A line of its own from the riser to each point, the door-free way: a trunk of one point.
      out.collectors[kind] = points.length
      points.forEach((p, i) => {
        const line = trunkOf(input, perimeter, [p], waterDoors, input.avoidMm?.water)
        const heightMm = base + i * COLLECTOR_STEP_MM
        fromHeight.set(p.id, heightMm)
        out.pipes.water_20.trunkMm += Math.round(line.lengthMm)
        out.why.elbow_20.corners += line.corners.length
        if (line.lengthMm > EPS) {
          out.why.elbow_20.ends += 1
          out.lines.push({ kind, diameterMm: 20, fromMm: Math.round(line.startMm), toMm: Math.round(line.startMm + line.lengthMm), heightMm })
        }
      })
      continue
    }
    const trunk = trunkOf(input, perimeter, points, waterDoors, input.avoidMm?.water)
    const ends = (trunk.left.length > 0 ? 1 : 0) + (trunk.right.length > 0 ? 1 : 0)
    out.pipes.water_20.trunkMm += Math.round(trunk.lengthMm)
    out.why.tee_20.branches += points.length - ends
    out.why.tee_20.riser += ends === 2 ? 1 : 0
    out.why.elbow_20.corners += trunk.corners.length
    out.why.elbow_20.ends += ends
    if (trunk.lengthMm > EPS) {
      out.lines.push({ kind, diameterMm: 20, fromMm: Math.round(trunk.startMm), toMm: Math.round(trunk.startMm + trunk.lengthMm), heightMm: base })
    }
  }

  const drains = input.points.filter((p) => p.kind === 'drain')
  if (drains.length > 0) {
    const trunk = trunkOf(input, perimeter, drains, [], input.avoidMm?.drain)
    const wide = (p: ArmPoint) => p.point.diameterMm === 110
    // The Ø110 way on each arm: from the riser out to its farthest toilet.
    const way = [trunk.left, trunk.right].map((arm) => far(arm.filter(wide)))
    for (const [i, arm] of [trunk.left, trunk.right].entries()) {
      const toilets = arm.filter(wide).length
      const narrow = arm.filter((p) => !wide(p))
      // Ø50 points beyond the Ø110 way (all of them, on an arm without a toilet) are a Ø50 run: its
      // farthest point takes the end, the others a tee each.
      const tail = toilets > 0 ? narrow.filter((p) => p.dist > way[i] + EPS) : narrow
      out.why.elbow_110.toilets += toilets
      if (tail.length > 0) {
        out.why.elbow_50.ends += 1
        out.why.tee_50.branches += tail.length - 1
      }
      // On the Ø110 way each Ø50 point joins it by a tee, and so does the tail.
      if (toilets > 0) out.why.tee_110_50.joins += narrow.length - tail.length + (tail.length > 0 ? 1 : 0)
    }
    for (const c of trunk.corners) {
      const onWide = c < 0 ? -c < way[0] - EPS : c < way[1] - EPS
      if (onWide) out.why.elbow_110.corners += 1
      else out.why.elbow_50.corners += 1
    }
    const total = Math.round(trunk.lengthMm)
    out.pipes.drain_110.trunkMm = Math.round(way[0] + way[1])
    out.pipes.drain_50.trunkMm = Math.max(0, total - out.pipes.drain_110.trunkMm)
    out.pipes.drain_110.branchMm = Math.round(drains.reduce((sum, p) => sum + (p.diameterMm === 110 ? height(p) : 0), 0))
    out.pipes.drain_50.branchMm = Math.round(drains.reduce((sum, p) => sum + (p.diameterMm === 110 ? 0 : height(p)), 0))
    // The trunk as drawn: Ø50, the Ø110 way through the riser, Ø50.
    const a = trunk.riserT - way[0], b = trunk.riserT + way[1]
    const stretch = (diameterMm: number, from: number, to: number) => {
      if (to - from > EPS) out.lines.push({ kind: 'drain', diameterMm, fromMm: Math.round(trunk.startMm + from), toMm: Math.round(trunk.startMm + to), heightMm: 0 })
    }
    stretch(50, 0, a)
    stretch(110, a, b)
    stretch(50, b, trunk.lengthMm)
  }

  const w = out.why
  out.fittings = {
    tee_20: w.tee_20.branches + w.tee_20.riser, elbow_20: w.elbow_20.corners + w.elbow_20.ends,
    outlet_20: w.outlet_20.points, valve_20: w.valve_20.lines,
    tee_50: w.tee_50.branches, elbow_50: w.elbow_50.corners + w.elbow_50.ends,
    tee_110_50: w.tee_110_50.joins, elbow_110: w.elbow_110.toilets + w.elbow_110.corners,
  }
  out.branches = input.points.map((p) => ({
    pointId: p.id, kind: p.kind, diameterMm: p.diameterMm, sMm: p.sMm,
    fromHeightMm: p.kind === 'drain' ? 0 : fromHeight.get(p.id) ?? (p.kind === 'hot' ? trunkMm + HOT_ABOVE_MM : trunkMm), toHeightMm: height(p),
  }))
  return out
}

/**
 * The studio's room as the rule wants it. Everything is rounded to whole mm here, so the backend,
 * which reads the same room in metres, is handed the very same numbers.
 */
export function schemeInput(geometry: RoomGeometry, riser: { wallId: string; positionMm: number }, points: readonly PlumbingPoint[], collector = false, route: PipeRoute = {}): SchemeInput {
  const walk = wallWalk(geometry)
  const own = roomModel(geometry).walls
  const wallsMm = walk.map((w) => Math.round(w.lengthM * 1000))
  const at = new Map<string, { startMm: number; lengthMm: number }>()
  let total = 0
  walk.forEach((w, i) => { at.set(w.id, { startMm: total, lengthMm: wallsMm[i] }); total += wallsMm[i] })
  const place = (wallId: string, positionMm: number): number | null => {
    const wall = at.get(wallId)
    if (!wall || !Number.isFinite(positionMm)) return null
    // Snapped to a millionth of a mm first: the backend works a door's middle out of a fraction, and a
    // half millimetre must round the same way on both sides (review minor 5).
    return wall.startMm + Math.min(wall.lengthMm, Math.max(0, Math.round(Math.round(positionMm * 1e6) / 1e6)))
  }

  const doorsMm: number[] = []
  for (const w of walk) {
    const wall = geometry.walls.find((g) => g.id === w.id)
    const frame = own.find((o) => o.id === w.id)
    if (!wall || !frame) continue
    // An opening is measured from the wall's own start; the walk may run the other way (lib/towelRail freeSpans).
    const forward = w.dirX * frame.dirX + w.dirZ * frame.dirZ > 0
    for (const e of resolveElementPositions(wall.elements, wall.length)) {
      if (e.type !== 'eshik' || !Number.isFinite(e.position) || !Number.isFinite(e.width)) continue
      const middle = e.position + e.width / 2
      const s = place(w.id, forward ? middle : w.lengthM * 1000 - middle)
      if (s != null) doorsMm.push(s)
    }
  }

  const out: SchemePoint[] = []
  for (const p of points) {
    const sMm = place(p.wallId, p.positionMm)
    if (sMm == null || !Number.isFinite(p.heightMm) || (p.kind !== 'drain' && p.kind !== 'cold' && p.kind !== 'hot')) continue
    out.push({
      id: p.id, kind: p.kind, diameterMm: p.kind !== 'drain' ? 20 : p.diameterMm === 110 ? 110 : 50,
      sMm, heightMm: Math.max(0, Math.round(p.heightMm)),
    })
  }
  const input: SchemeInput = { wallsMm, doorsMm, riserMm: place(riser.wallId, riser.positionMm) ?? 0, points: out }
  if (collector) input.collector = true
  const avoidMm: NonNullable<SchemeInput['avoidMm']> = {}
  for (const kind of ['water', 'drain'] as const) {
    const spot = route.avoid?.[kind]
    const s = spot ? place(spot.wallId, spot.positionMm) : null
    if (s != null) avoidMm[kind] = s
  }
  if (Object.keys(avoidMm).length > 0) input.avoidMm = avoidMm
  if (route.waterTrunk === 'floor' || route.waterTrunk === 'high') input.waterTrunkMm = WATER_TRUNK_HEIGHTS[route.waterTrunk]
  return input
}

/** The scheme of a studio room. */
export function pipeScheme(geometry: RoomGeometry, riser: { wallId: string; positionMm: number }, points: readonly PlumbingPoint[], collector = false, route: PipeRoute = {}): PipeScheme {
  return buildScheme(schemeInput(geometry, riser, points, collector, route))
}

// ─── Drawing it ──────────────────────────────────────────────────────────────

/** How far the drawn pipes run off the wall, metres. */
const OFF_WALL_M = 0.04

export interface SchemePolyline { key: string; kind: SchemeKind; diameterMm: number; points: Array<[number, number, number]> }

/** The room's walls as the scheme measured them (whole mm), with loop positions turned into plan points 40 mm off the walls. */
function walkFrame(geometry: RoomGeometry) {
  const walk = wallWalk(geometry)
  if (walk.length === 0) return null
  const lengthMm = walk.map((w) => Math.round(w.lengthM * 1000))
  const startMm: number[] = []
  let perimeter = 0
  for (const l of lengthMm) { startMm.push(perimeter); perimeter += l }
  if (perimeter <= 0) return null

  /** The wall a loop position lies on (at a corner, the one that begins there). */
  const wallAt = (posMm: number): number => {
    let pos = ((posMm % perimeter) + perimeter) % perimeter
    if (perimeter - pos < EPS) pos = 0
    let i = walk.length - 1
    while (i > 0 && startMm[i] > pos + EPS) i--
    return i
  }

  /** Plan position of a loop position, off the wall; at a corner, off both walls that meet there. */
  const at = (posMm: number): [number, number] => {
    let pos = ((posMm % perimeter) + perimeter) % perimeter
    if (perimeter - pos < EPS) pos = 0
    const i = wallAt(pos)
    const w = walk[i]
    if (Math.abs(pos - startMm[i]) <= EPS) {
      const prev = walk[(i - 1 + walk.length) % walk.length]
      const k = OFF_WALL_M / Math.max(1e-3, 1 + prev.nx * w.nx + prev.nz * w.nz)
      return [w.startX + (prev.nx + w.nx) * k, w.startZ + (prev.nz + w.nz) * k]
    }
    const s = lengthMm[i] > 0 ? (pos - startMm[i]) / lengthMm[i] * w.lengthM : 0
    return [w.startX + w.dirX * s + w.nx * OFF_WALL_M, w.startZ + w.dirZ * s + w.nz * OFF_WALL_M]
  }

  return { walk, lengthMm, startMm, perimeter, wallAt, at }
}

/**
 * The scheme as lines to draw, in world metres `[x, y, z]` (room-centred, like furniture): each trunk
 * stretch along the walls, 40 mm off them and broken at the room corners it passes, at its height;
 * each branch a vertical line at its point's place. Nothing is drawn on a wall in `hiddenWalls` (the one
 * the camera looks through): a trunk crossing it is drawn as its stretches on either side.
 */
export function schemePolylines(geometry: RoomGeometry, scheme: PipeScheme, hiddenWalls?: ReadonlySet<string>): SchemePolyline[] {
  const frame = walkFrame(geometry)
  if (!frame || (scheme.lines.length === 0 && scheme.branches.length === 0)) return []
  const { walk, startMm, perimeter, wallAt, at } = frame
  const hidden = (i: number) => hiddenWalls?.has(walk[i].id) ?? false

  const out: SchemePolyline[] = []
  for (const line of scheme.lines) {
    const y = line.heightMm / 1000
    const stops = [line.fromMm]
    for (let lap = Math.floor(line.fromMm / perimeter); lap * perimeter < line.toMm; lap++) {
      for (const c of startMm) {
        const corner = c + lap * perimeter
        if (corner > line.fromMm + EPS && corner < line.toMm - EPS) stops.push(corner)
      }
    }
    stops.sort((a, b) => a - b)
    stops.push(line.toMm)
    // Between two stops the line is on one wall: the one holding their middle. Runs of shown walls are drawn.
    const runs: number[][] = []
    let run: number[] = []
    for (let k = 0; k + 1 < stops.length; k++) {
      if (hidden(wallAt((stops[k] + stops[k + 1]) / 2))) { if (run.length) runs.push(run); run = []; continue }
      if (run.length === 0) run.push(stops[k])
      run.push(stops[k + 1])
    }
    if (run.length) runs.push(run)
    const base = `trunk-${line.kind}-${line.diameterMm}-${line.fromMm}`
    runs.forEach((r, n) => out.push({
      key: n === 0 ? base : `${base}-${n}`, kind: line.kind, diameterMm: line.diameterMm,
      points: r.map((s) => { const [x, z] = at(s); return [x, y, z] }),
    }))
  }
  for (const b of scheme.branches) {
    if (b.fromHeightMm === b.toHeightMm) continue
    // A point in a corner is on both walls there: hidden with either.
    const i = wallAt(b.sMm)
    const atCorner = Math.abs(((b.sMm % perimeter) + perimeter) % perimeter - startMm[i]) <= EPS
    if (hidden(i) || (atCorner && hidden((i - 1 + walk.length) % walk.length))) continue
    const [x, z] = at(b.sMm)
    out.push({ key: `branch-${b.pointId}`, kind: b.kind, diameterMm: b.diameterMm, points: [[x, b.fromHeightMm / 1000, z], [x, b.toHeightMm / 1000, z]] })
  }
  return out
}

/**
 * The way a pipe takes from the riser to one point, in world metres, as the runs to draw in path order:
 * along the point's trunk line (the stretches of its kind that hold both loop positions, corners passed
 * included, 40 mm off the wall, at the trunk's height), then up or down the branch. Stretches on a wall in
 * `hiddenWalls` are left out, so a path crossing one is two runs; the branch is left out when its point's
 * wall is hidden. `[]` for an unknown point or when nothing can be drawn.
 */
export function pathToPoint(geometry: RoomGeometry, scheme: PipeScheme, riserMm: number, pointId: string, hiddenWalls?: ReadonlySet<string>): Array<Array<[number, number, number]>> {
  const frame = walkFrame(geometry)
  const branch = scheme.branches.find((b) => b.pointId === pointId)
  if (!frame || !branch) return []
  const { walk, startMm, perimeter, wallAt, at } = frame
  const hidden = (i: number) => hiddenWalls?.has(walk[i].id) ?? false
  const i = wallAt(branch.sMm)
  const atCorner = Math.abs(((branch.sMm % perimeter) + perimeter) % perimeter - startMm[i]) <= EPS
  if (hidden(i) || (atCorner && hidden((i - 1 + walk.length) % walk.length))) return []

  const mod = (v: number) => ((v % perimeter) + perimeter) % perimeter
  const collector = branch.kind !== 'drain' && scheme.collectors[branch.kind] > 0
  const same = (a: number, b: number) => Math.abs(mod(a - b + perimeter / 2) - perimeter / 2) <= EPS
  // A collector's line joins the riser to its point, the point at either end (the left arm's starts there, the right arm's ends there);
  // otherwise the lines of the kind are one trunk, joined where they meet.
  const lines = scheme.lines
    .filter((l) => l.kind === branch.kind && (!collector || same(l.fromMm, branch.sMm) || same(l.toMm, branch.sMm)))
    .map((l) => ({ from: l.fromMm, to: l.toMm }))
    .sort((a, b) => a.from - b.from)
  const spans: Array<{ from: number; to: number }> = []
  for (const l of lines) {
    const last = spans[spans.length - 1]
    if (last && l.from <= last.to + EPS) last.to = Math.max(last.to, l.to)
    else spans.push({ ...l })
  }
  const within = (pos: number, span: { from: number; to: number }): number[] => {
    const out: number[] = []
    for (let lap = Math.floor((span.from - pos) / perimeter) - 1; pos + lap * perimeter <= span.to + EPS; lap++) {
      const v = pos + lap * perimeter
      if (v >= span.from - EPS) out.push(v)
    }
    return out
  }
  // The shortest way between the two positions, over the first stretch that holds both.
  const ways: Array<{ r: number; s: number }> = []
  for (const span of spans) {
    for (const r of within(riserMm, span)) for (const s of within(branch.sMm, span)) ways.push({ r, s })
    if (ways.length > 0) break
  }
  if (ways.length === 0) return []
  const route = ways.reduce((best, w) => (Math.abs(w.s - w.r) < Math.abs(best.s - best.r) ? w : best))

  const y = branch.fromHeightMm / 1000
  const lo = Math.min(route.r, route.s)
  const hi = Math.max(route.r, route.s)
  const stops = [lo]
  for (let lap = Math.floor(lo / perimeter) - 1; lap * perimeter < hi; lap++) {
    for (const c of startMm) {
      const corner = c + lap * perimeter
      if (corner > lo + EPS && corner < hi - EPS) stops.push(corner)
    }
  }
  stops.sort((a, b) => a - b)
  if (hi - lo > EPS) stops.push(hi)
  if (route.r > route.s) stops.reverse()
  // Between two stops the pipe is on one wall (the one holding their middle); a hidden one is left out.
  const runs: Array<Array<[number, number, number]>> = []
  let run: Array<[number, number, number]> = []
  const spot = (p: number): [number, number, number] => { const [x, z] = at(p); return [x, y, z] }
  for (let k = 0; k + 1 < stops.length; k++) {
    if (hidden(wallAt((stops[k] + stops[k + 1]) / 2))) { if (run.length) runs.push(run); run = []; continue }
    if (run.length === 0) run.push(spot(stops[k]))
    run.push(spot(stops[k + 1]))
  }
  if (branch.fromHeightMm !== branch.toHeightMm) {
    const [x, , z] = spot(route.s)
    if (run.length === 0) run.push([x, y, z])
    run.push([x, branch.toHeightMm / 1000, z])
  }
  if (run.length) runs.push(run)
  return runs.filter((r) => r.length >= 2)
}

/** The pipe colours in 3D and in the panel: the drain a dark slate, so it reads on a light floor (mobile QA 2026-11-12). */
export const PIPE_COLOUR = { drain: '#475569', cold: '#3B82F6', hot: '#EF4444' } as const

/** How high a line at floor level is drawn, metres: just above the floor, so the floor does not cover it. */
export const FLOOR_LIFT_M = 0.015

/** A scheme line's points as drawn: nothing below `FLOOR_LIFT_M`. The scheme's heights are unchanged. */
export function drawnPoints(line: SchemePolyline): Array<[number, number, number]> {
  return line.points.map(([x, y, z]) => [x, Math.max(y, FLOOR_LIFT_M), z])
}
