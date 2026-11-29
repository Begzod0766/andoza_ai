/** The pipe card's choices (spec 2026-11-24 § B): what each one would cost against the scheme as it is. */
import { describe, it, expect } from 'vitest'
import type { DesignState, PlumbingPoint, RoomGeometry } from '@/store/types'
import { avoidIsLegal, buildScheme, pipeScheme, routeOf, schemeInput, type SchemeInput } from '@/lib/pipeScheme'
import { plumbingSummary } from '@/lib/plumbingRuns'
import { pipeCost, type PlumbingPrices } from '@/lib/pipeCost'
import type { PipeSel } from '@/features/studio/pipeSelection'
import { pipeOptions } from '@/lib/pipeOptions'
import money from './fixtures/pipeCost.json'

const prices = money.prices as PlumbingPrices

// A 2500 × 2000 room walked A, B, C, D (corners 0, 2500, 4500, 7000), a door on D at 8000, the riser at D's start (7000).
const geometry = {
  walls: (['A', 'B', 'C', 'D'] as const).map((id, i) => ({
    id, length: i % 2 ? 2000 : 2500, elements: id === 'D' ? [{ id: 'door', type: 'eshik', position: 650, width: 700 }] : [],
  })),
} as unknown as RoomGeometry
const riser = { wallId: 'D', positionMm: 0 }
const pt = (id: string, kind: PlumbingPoint['kind'], wallId: string, positionMm: number, heightMm: number): PlumbingPoint =>
  ({ id, kind, diameterMm: kind === 'drain' ? 50 : 20, wallId, positionMm, heightMm })
// Water at 1000 and 3000 (B 500); drains at the same places. Drain trunk: 7000 → 9000|0 → 3000 (5000), the cut 3000 → 7000.
const points = [pt('c1', 'cold', 'A', 1000, 550), pt('c2', 'cold', 'B', 500, 550), pt('d1', 'drain', 'A', 1000, 0), pt('d2', 'drain', 'B', 500, 0)]
const coldSel: PipeSel = { kind: 'cold', group: 'water', at: { wallId: 'B', positionMm: 1000 }, world: [0, 0.2, 0], key: 'trunk-cold-20-1000' }
// On D at 8000: on the drain trunk, past the door.
const drainSel: PipeSel = { kind: 'drain', group: 'drain', at: { wallId: 'D', positionMm: 1000 }, world: [0, 0, 0], key: 'trunk-drain-50-7000' }
const opts = (sel: PipeSel, ds: DesignState = {} as DesignState, p: PlumbingPrices | null = prices) =>
  pipeOptions({ geometry, riser, points, ds, sel, prices: p })

describe('avoidIsLegal', () => {
  const input: SchemeInput = { wallsMm: [2500, 2000, 2500, 2000], doorsMm: [8000], riserMm: 7000, points: [
    { id: 'c1', kind: 'cold', diameterMm: 20, sMm: 1000, heightMm: 550 }, { id: 'd1', kind: 'drain', diameterMm: 50, sMm: 3000, heightMm: 0 },
  ] }
  it('water with one door: only the door\'s gap', () => {
    expect(avoidIsLegal(input, 'water', 4000)).toBe(false)
    expect(avoidIsLegal(input, 'water', 8500)).toBe(true)
  })
  it('a drain is handed no doors, and so is a floor water trunk', () => {
    expect(avoidIsLegal(input, 'drain', 5000)).toBe(true)
    expect(avoidIsLegal({ ...input, waterTrunkMm: 0 }, 'water', 4000)).toBe(true)
  })
  it('a spot on a point or the riser is in no gap', () => {
    expect(avoidIsLegal(input, 'drain', 3000)).toBe(false)
    expect(avoidIsLegal(input, 'drain', 7000)).toBe(false)
  })
})

describe('pipeOptions', () => {
  it('a cold pipe whose gap has no door: one way only', () => {
    const o = opts(coldSel)!
    expect(o.title).toBe('title_cold')
    expect(o.way).toEqual({ kind: 'one_way_door' })
    // water 6000 trunk + 700 branches, with the reserve
    expect(o.lengthM).toBeCloseTo(7.7, 1)
  })
  it('a drain can go round the other way: 5000 → 6000 mm of trunk', () => {
    const o = opts(drainSel)!
    expect(o.title).toBe('title_drain')
    expect(o.way.kind).toBe('other')
    if (o.way.kind !== 'other') throw new Error()
    expect(o.way.delta.m).toBeGreaterThan(0)
    expect(o.way.delta.uzs).toBeGreaterThan(0)
    // To the so'm, as the estimate shows it (phone QA 2026-11-29: the card said 136 000, the estimate 136 050).
    const cost = (avoid?: { drain: { wallId: string; positionMm: number } }) => {
      const route = routeOf({ pipeAvoid: avoid } as DesignState)
      return pipeCost(buildScheme(schemeInput(geometry, riser, points, false, route)), prices, { pipesInWall: true, waterTrunkInFloor: false })
    }
    expect(o.way.delta.uzs).toBe(cost({ drain: o.way.spot }) - cost())
    expect(o.height).toBeUndefined()
    expect(o.join).toBeUndefined()
  })
  it('with the avoid set: back', () => {
    const o = opts(drainSel, { pipeAvoid: { drain: drainSel.at } } as DesignState)!
    expect(o.way.kind).toBe('back')
    if (o.way.kind !== 'back') throw new Error()
    expect(o.way.delta.m).toBeLessThan(0)
  })
  it('heights and joins for water', () => {
    const o = opts(coldSel)!
    expect(o.height!.default).toBe('current')
    expect((o.height!.high as { m: number }).m).toBeGreaterThan(0)
    expect(o.join!.tee).toBe('current')
    expect((o.join!.collector as { uzs: number }).uzs).toBeGreaterThan(0)
    const high = opts(coldSel, { waterTrunk: 'high' } as DesignState)!
    expect(high.height!.high).toBe('current')
    expect((high.height!.default as { m: number }).m).toBeLessThan(0)
  })
  it('a floor trunk saves its wall chase: why «Polda» can add metres yet cost less (phone QA 2026-11-29)', () => {
    const chased = opts(coldSel)!.height!.floor as { uzs: number }
    const bare = opts(coldSel, { pipesInWall: false } as DesignState)!.height!.floor as { uzs: number }
    // Same pipe either way; with pipes in the wall the floor trunk also drops the trunk's chase.
    expect(chased.uzs).toBeLessThan(bare.uzs)
  })
  it('no prices: metres only', () => {
    const o = opts(coldSel, {} as DesignState, null)!
    const deltas = [o.height!.floor, o.height!.high, o.join!.collector] as Array<{ uzs: number | null }>
    for (const d of deltas) expect(d.uzs).toBeNull()
    const d = opts(drainSel, {} as DesignState, null)!
    if (d.way.kind !== 'other') throw new Error()
    expect(d.way.delta.uzs).toBeNull()
  })
  it('the card closes when its pipe is gone', () => {
    expect(opts({ ...coldSel, kind: 'hot' })).toBeNull()
    expect(opts({ ...coldSel, at: { wallId: '', positionMm: 0 } })).toBeNull()
  })
  it('a Ø110 stretch is wide', () => {
    expect(opts({ ...drainSel, key: 'trunk-drain-110-7000' })!.wide).toBe(true)
    expect(opts(drainSel)!.wide).toBe(false)
  })
  it('a drain tap on a point\'s exact place: still «other», on a spot 1 mm off that really moves the trunk', () => {
    // d1's branch, at A 1000 (loop 1000): a node, in no gap. Toward the riser along the trunk is the gap 7000 → 1000.
    const sel: PipeSel = { ...drainSel, at: { wallId: 'A', positionMm: 1000 }, key: 'branch-d1' }
    const o = opts(sel)!
    expect(o.way.kind).toBe('other')
    if (o.way.kind !== 'other') throw new Error()
    expect(o.way.spot).toEqual({ wallId: 'A', positionMm: 999 })
    const before = pipeScheme(geometry, riser, points, false, {})
    const after = pipeScheme(geometry, riser, points, false, routeOf({ pipeAvoid: { drain: o.way.spot } }))
    expect(after.pipes.drain_50.trunkMm).not.toBe(before.pipes.drain_50.trunkMm)
    expect(o.way.delta.m).not.toBe(0)
  })
  it('a tap on the riser\'s place: the first legal side', () => {
    const o = opts({ ...drainSel, at: { wallId: 'D', positionMm: 0 } })!
    expect(o.way.kind).toBe('other')
    if (o.way.kind !== 'other') throw new Error()
    expect(o.way.spot).not.toEqual({ wallId: 'D', positionMm: 0 })
  })
  it('an «other» on a gap spot keeps the tapped spot', () => {
    const o = opts(drainSel)!
    if (o.way.kind !== 'other') throw new Error()
    expect(o.way.spot).toEqual(drainSel.at)
  })
  it('the title\'s length is the panel\'s (plumbingSummary)', () => {
    const sum = plumbingSummary(geometry, points, riser)
    expect(opts(coldSel)!.lengthM).toBe(sum.water.m)
    expect(opts(drainSel)!.lengthM).toBe(sum.drain.m)
  })
})
