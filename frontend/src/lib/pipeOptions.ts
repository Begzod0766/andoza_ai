/**
 * The pipe card's choices (spec 2026-11-24 § B): for a tapped pipe, the other ways its group could run and
 * what each would change against the scheme as it is now: pipe metres (with the reserve) and so'm. Worked
 * out on the front from the alternative schemes, ≤ 5 `buildScheme` calls per card; nothing cached.
 */
import type { DesignState, PlumbingPoint, RoomGeometry } from '@/store/types'
import { RESERVE, wallWalk, type RiserAt } from '@/lib/plumbingRuns'
import { avoidSpot, buildScheme, routeOf, schemeInput, trunkDoors, type PipeRoute, type PipeScheme, type SchemeInput } from '@/lib/pipeScheme'
import { pipeCost, type PlumbingPrices } from '@/lib/pipeCost'
import type { PipeSel } from '@/features/studio/pipeSelection'

/** A choice's difference: `m` with the reserve, one decimal; `uzs` to the so'm, as the estimate shows it (phone QA
 * 2026-11-29: rounded to 1 000 it read 136 000 against the estimate's 136 050), null without prices. */
export interface PipeDelta { m: number; uzs: number | null }
export type PipeHeight = 'floor' | 'default' | 'high'
export type PipeJoin = 'tee' | 'collector'
export interface PipeOptions {
  title: 'title_cold' | 'title_hot' | 'title_drain'
  /** The tapped stretch is Ø110. */
  wide: boolean
  /** The group's total length, metres, with the reserve (as `plumbingSummary` shows it). */
  lengthM: number
  /**
   * `other`: the avoid spot to write (`spot`, the tap or 1 mm beside it when the tap is on a node). `none`: no
   * second route and no door to blame (a drain or a floor trunk tapped where no side is legal): no «Yo'l» row.
   */
  way: { kind: 'other'; spot: RiserAt; delta: PipeDelta } | { kind: 'back'; delta: PipeDelta } | { kind: 'one_way_door' } | { kind: 'none' }
  height?: Record<PipeHeight, PipeDelta | 'current'>
  join?: Record<PipeJoin, PipeDelta | 'current'>
}

const round2 = (x: number) => Math.round(x * 100) / 100
/** -0 shown as 0. */
const clean = (x: number) => (x === 0 ? 0 : x)

/** A group's metres as the estimate counts them: each pipe kind rounded to cm, with the reserve. */
function groupM(s: PipeScheme, group: 'water' | 'drain', reserve: number): number {
  const m = (l: { trunkMm: number; branchMm: number }) => round2(((l.trunkMm + l.branchMm) / 1000) * reserve)
  return group === 'water' ? m(s.pipes.water_20) : m(s.pipes.drain_50) + m(s.pipes.drain_110)
}

/** A loop position (mm, any lap) as a place on a wall, by the walls' whole-mm lengths the input was built from. */
function atLoop(geometry: RoomGeometry, input: SchemeInput, mm: number): RiserAt | null {
  const walk = wallWalk(geometry)
  const perimeter = input.wallsMm.reduce((a, b) => a + b, 0)
  if (walk.length !== input.wallsMm.length || !(perimeter > 0)) return null
  let v = ((mm % perimeter) + perimeter) % perimeter
  for (let i = 0; i < walk.length; i++) {
    if (v < input.wallsMm[i] || i === walk.length - 1) return { wallId: walk[i].id, positionMm: Math.round(v) }
    v -= input.wallsMm[i]
  }
  return null
}

const withTrunk = (route: PipeRoute, h: PipeHeight): PipeRoute => {
  const { waterTrunk: _, ...rest } = route
  return h === 'default' ? rest : { ...rest, waterTrunk: h }
}

export function pipeOptions(args: {
  geometry: RoomGeometry; riser: RiserAt; points: readonly PlumbingPoint[]; ds: DesignState; sel: PipeSel; prices: PlumbingPrices | null
}): PipeOptions | null {
  const { geometry, riser, points, ds, sel, prices } = args
  if (!wallWalk(geometry).some((w) => w.id === sel.at.wallId)) return null
  const collector = ds.waterScheme === 'collector'
  const route = routeOf(ds)
  const nowInput = schemeInput(geometry, riser, points, collector, route)
  if (!nowInput.points.some((p) => p.kind === sel.kind)) return null
  const now = buildScheme(nowInput)
  const group = sel.group
  const reserve = prices?.reserve ?? RESERVE
  const cost = (s: PipeScheme, r: PipeRoute) =>
    prices ? pipeCost(s, prices, { pipesInWall: ds.pipesInWall !== false, waterTrunkInFloor: r.waterTrunk === 'floor' }) : null
  const nowCost = cost(now, route)
  const nowM = groupM(now, group, reserve)
  const delta = (alt: PipeScheme, r: PipeRoute): PipeDelta => {
    const c = cost(alt, r)
    return {
      m: clean(Math.round((groupM(alt, group, reserve) - nowM) * 10) / 10),
      uzs: c === null || nowCost === null ? null : clean(Math.round(c - nowCost)),
    }
  }
  const alt = (r: PipeRoute, withCollector = collector) => delta(buildScheme(schemeInput(geometry, riser, points, withCollector, r)), r)

  let way: PipeOptions['way']
  if (route.avoid?.[group]) {
    const { [group]: _, ...others } = route.avoid
    const { avoid: __, ...rest } = route
    const r: PipeRoute = Object.keys(others).length > 0 ? { ...rest, avoid: others } : rest
    way = { kind: 'back', delta: alt(r) }
  } else {
    const tapped: PipeRoute = { ...route, avoid: { ...route.avoid, [group]: sel.at } }
    const input = schemeInput(geometry, riser, points, collector, tapped)
    const tapMm = input.avoidMm?.[group]
    const spotMm = tapMm === undefined ? null : avoidSpot(input, group, tapMm, sel.key.startsWith('branch-'))
    const spot = spotMm === null ? null : spotMm === tapMm ? sel.at : atLoop(geometry, input, spotMm)
    if (spot) {
      const r: PipeRoute = { ...route, avoid: { ...route.avoid, [group]: spot } }
      way = { kind: 'other', spot, delta: spot === sel.at ? delta(buildScheme(input), r) : alt(r) }
    } else {
      way = trunkDoors(input, group).length > 0 ? { kind: 'one_way_door' } : { kind: 'none' }
    }
  }

  const { water_20, drain_50, drain_110 } = now.pipes
  const lengthM = round2(((group === 'water'
    ? water_20.trunkMm + water_20.branchMm
    : drain_50.trunkMm + drain_50.branchMm + drain_110.trunkMm + drain_110.branchMm) / 1000) * RESERVE)
  const wide = sel.kind === 'drain' && (sel.key.startsWith('trunk-drain-110-')
    || now.branches.some((b) => `branch-${b.pointId}` === sel.key && b.diameterMm === 110))
  const out: PipeOptions = { title: `title_${sel.kind}`, wide, lengthM, way }
  if (group === 'water') {
    const h = route.waterTrunk ?? 'default'
    out.height = {
      floor: h === 'floor' ? 'current' : alt(withTrunk(route, 'floor')),
      default: h === 'default' ? 'current' : alt(withTrunk(route, 'default')),
      high: h === 'high' ? 'current' : alt(withTrunk(route, 'high')),
    }
    out.join = {
      tee: collector ? alt(route, false) : 'current',
      collector: collector ? 'current' : alt(route, true),
    }
  }
  return out
}
