import { afterEach, beforeEach, expect, it } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import { measuredFootprints } from '@/features/studio/furnitureNudge'
import { plannerSession } from '@/features/studio/plannerSession'
import type { CatalogFurniture } from '@/lib/api'
import { ALL_PARTS, applyDesignPlan } from '../aiDesign'
import { blocksOpening, overlaps, roomModel } from '../aiDesignLayout'
import { inFront } from '../spaceObstacles'
import { planSpace, type PlannerInput, type PlannerItem, type Role } from '../spacePlanner'
import { washerBox } from '../washer'
import { passageOpen } from '../walkway'

const room = (w = 4000, d = 3000) => ({
  walls: ['A', 'B', 'C', 'D'].map((id, i) => ({ id, length: i % 2 ? d : w, elements: [] })),
})
const piece = (id: string, role: Role, w: number, d: number): PlannerItem =>
  ({ id, role, rect: { w, d, x: 0, z: 0, rotation: 0 }, name: id, h: role === 'rug' ? 0.02 : 0.8 })
const input = (...items: PlannerItem[]): PlannerInput => ({ geometry: room(), items, solid: [], ceiling: 2.7, overhead: [] })
const sofa = piece('s', 'sofa', 2.1, 0.95)
const carpet = piece('r', 'rug', 2.4, 1.7)
const catalog = [sofa, piece('c', 'wardrobe', 1.2, 0.6), carpet, piece('r2', 'rug', 1.8, 1.2)].map(p => ({
  id: p.id, name_uz: p.role, footprint_w: p.rect.w * 100, footprint_d: p.rect.d * 100, height_cm: p.h * 100,
  glb_url: 'model.glb', category: p.role === 'rug' ? 'gilam' : 'other', placement: 'pol',
})) as CatalogFurniture[]
afterEach(() => { measuredFootprints.clear() })
beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ geometry: room(), catalogFurniture: catalog, lights: [], furniture: [], washers: [] })
})

it('keeps the body and the operating space of a machine on every wall free in preset/AI layouts', () => {
  for (const wall of room().walls) {
    const washer = { id: 'm', wallId: wall.id, positionMm: wall.length / 2 }
    const body = washerBox(room(), washer)!
    for (const id of ['s', 'c']) {
      useRoomStore.setState({ washers: [washer], furniture: [] })
      const row = catalog.find(c => c.id === id)!
      applyDesignPlan({ title: '', summary: '', warnings: [], walls: {}, floor: null, lights: [],
        furniture: [{ id, name: row.name_uz, role: id === 's' ? 'sofa' : 'wardrobe' }] }, ALL_PARTS, catalog, 'mehmonxona')
      const [f] = useRoomStore.getState().furniture
      expect(f?.furniture_id).toBe(id)
      const rect = { x: f.x / 1000, z: f.y / 1000, rotation: f.rotation, w: row.footprint_w! / 100, d: row.footprint_d! / 100 }
      expect(overlaps(rect, body, 0) || overlaps(rect, inFront(body), 0)).toBe(false)
    }
  }
})

it('ranks three genuinely distinct, deterministic full layouts without moving a pinned washer', () => {
  const data = input(sofa, carpet, { ...piece('m', 'machine', 0.6, 0.6), locked: true,
    rect: washerBox(room(), { wallId: 'B', positionMm: 1500 })! })
  const result = planSpace(data)
  expect(result.choices).toHaveLength(3)
  expect(result).toEqual(planSpace(data))
  const anchors = new Set()
  for (const choice of result.choices) {
    const get = (id: string) => choice.placements.find(p => p.id === id)!.rect
    expect(get('m')).toEqual(data.items[2].rect)
    expect(overlaps(get('s'), get('m'), 0) || overlaps(get('s'), inFront(get('m')), 0)).toBe(false)
    expect(roomModel(data.geometry).inside(get('r'))).toBe(true)
    anchors.add(JSON.stringify(get('s')))
  }
  expect(anchors.size).toBeGreaterThan(1)
})

it('keeps two rugs separate even in a small room, and never silently drops an instance', () => {
  const result = planSpace(input(sofa, carpet, piece('other', 'rug', 1.8, 1.2)))
  expect(result.choices.length).toBeGreaterThan(0)
  for (const choice of result.choices) {
    const rugs = choice.placements.filter(p => p.role === 'rug')
    expect(rugs).toHaveLength(2)
    expect(overlaps(rugs[0].rect, rugs[1].rect, 0)).toBe(false)
  }
})

it('respects two doors and a low window, and does not manufacture extra dining chairs', () => {
  const data = input(piece('table', 'dining_table', 1.4, 0.8), piece('a', 'dining_chair', 0.45, 0.5),
    piece('b', 'dining_chair', 0.45, 0.5), { ...piece('cab', 'wardrobe', 1, 0.6), h: 2 })
  data.geometry = room(6000, 5000)
  for (const [i, w] of data.geometry.walls.entries()) if (i < 3)
    w.elements.push({ id: w.id, type: i === 1 ? 'deraza' : 'eshik', position: 1000, width: 900, height: 2000, sill_height: 900 })
  const model = roomModel(data.geometry)
  const { choices } = planSpace(data)
  expect(choices).toHaveLength(3)
  for (const choice of choices) {
    expect(choice.placements.map(p => p.id).sort()).toEqual(['a', 'b', 'cab', 'table'])
    expect(passageOpen(model, choice.placements.map(p => p.rect))).toBe(true)
    for (const p of choice.placements) {
      expect(blocksOpening(p.rect, p.id === 'cab', model, { doors: true, windows: true })).toBe(false)
      expect(choice.placements.some(o => o !== p && overlaps(o.rect, p.rect, 0))).toBe(false)
    }
  }
})

it('can explain empty, pinned, oversized, over-height and blocked layouts without returning fake alternatives', () => {
  expect(planSpace(input()).issue).toBe('empty')
  expect(planSpace(input({ ...sofa, locked: true })).issue).toBe('locked')
  expect(planSpace(input(piece('XXL', 'bed', 5, 4))).issue).toBe('fit')
  expect(planSpace(input({ ...sofa, h: 2.84 }))).toMatchObject({ choices: [], issue: 'height', cm: 14 })
  const data = input(sofa)
  data.overhead = [{ rect: { ...sofa.rect, w: 4, d: 3 }, bottom: 0.7 }]
  expect(planSpace(data).choices).toEqual([])
})

it('keeps item IDs, prices, dimensions, linked objects, hidden objects and fixture IDs across preview and apply', () => {
  const table = { id: 'table', furniture_id: 'c', name: 'Table', x: 0, y: 0, rotation: 0, scaleOverride: 1.1, lengthCm: 125, unitPriceUzs: 500 }
  const linked = { id: 'linked', furniture_id: 'r', x: 0, y: 0, rotation: 0, tabletop: { id: 'table', x: 0, y: 0, rotation: 0 }, elevationMm: 900 }
  const removed = { ...table, owned: true, removed: true, id: 'gone' }
  useRoomStore.setState({ furniture: [table, linked, removed], washers: [{ id: 'machine', wallId: 'A', positionMm: 1800 }] })
  const s = useRoomStore.getState()
  const session = plannerSession(s)
  expect(session.input.items).toHaveLength(2)
  expect(session.input.items[0].rect).toMatchObject({ w: 1.25, d: 0.66 })
  const choice = planSpace(session.input).choices[0]
  const projected = session.project(choice, new Set())
  expect(session.current()).toBe(true)
  expect(useRoomStore.getState().furniture).toBe(s.furniture)
  expect(projected.furniture[0]).toMatchObject({ id: 'table', unitPriceUzs: 500, scaleOverride: 1.1, lengthCm: 125 })
  expect(projected.furniture[1].x).toBe(projected.furniture[0].x)
  expect(projected.furniture[1].y).toBe(projected.furniture[0].y)
  expect(projected.furniture[2]).toEqual(removed)
  expect(projected.washers[0]).toMatchObject({ wallId: 'A', id: 'machine' })
  useRoomStore.setState({ geometry: room(5000) })
  expect(session.current()).toBe(false)
})

it('lets a person reach the sofa from the side of its coffee table, keeping the complete group', () => {
  const data = input(piece('sofa', 'sofa', 2.1, 0.9), piece('table', 'coffee_table', 1, 0.55),
    piece('tv', 'tv_unit', 1.6, 0.4), piece('rug', 'rug', 2.4, 1.5))
  data.geometry = room(4000, 3500)
  data.geometry.walls[0].elements.push({ id: 'door', type: 'eshik', height: 2100, width: 900, position: 550, positionAuto: false })
  const options = planSpace(data).choices
  expect(options).toHaveLength(3)
  for (const plan of options) {
    const rect = (id: string) => plan.placements.find(p => p.id === id)!.rect
    const sofa = rect('sofa'), table = rect('table')
    const gap = Math.hypot(sofa.x - table.x, sofa.z - table.z) - (sofa.d + table.d) / 2
    expect(gap).toBeCloseTo(0.48)
    expect(passageOpen(roomModel(data.geometry), plan.placements.filter(p => p.role !== 'rug').map(p => p.rect))).toBe(true)
  }
})

it('finds complete routes beside the coffee table with two rugs, a washer, a lamp and storage', () => {
  const data = input(piece('sofa', 'sofa', 2.1884, 1.0228), { ...piece('w', 'wardrobe', 1, 0.56), h: 1.92 },
    piece('r1', 'rug', 2.4, 1.41), piece('r2', 'rug', 1.8, 1.8), piece('c', 'coffee_table', 1.096, 0.538),
    piece('lamp', 'lamp', 0.4, 0.4), { ...piece('m', 'machine', 0.6, 0.6), locked: true,
      rect: { w: 0.6, d: 0.6, x: 2.68, z: -1.1, rotation: -Math.PI / 2 } })
  data.geometry = room(6000, 5000)
  data.geometry.walls[0].elements.push({ id: 'door', type: 'eshik', height: 2100, width: 900, position: 550, positionAuto: false })
  data.geometry.walls[2].elements.push({ id: 'window', type: 'deraza', height: 1400, sill_height: 900, width: 1400, position: 2300, positionAuto: false })
  const initial = [[-0.45, -1.92, 0], [-2.42, 2.18, Math.PI], [-0.65, -0.85, 0], [1.4, 1.16, 0], [0, 0.5, 0], [1.9, 1.9, 0]]
  for (const [i, [x, z, rotation]] of initial.entries()) Object.assign(data.items[i].rect, { x, z, rotation })
  const options = planSpace(data).choices
  expect(options.map(c => c.placements.length)).toEqual([7, 7, 7])
  const anchors = options.map(c => c.placements.find(p => p.role === 'sofa')!.rect)
  for (const [i, a] of anchors.entries()) for (const b of anchors.slice(0, i))
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(1.1)
})

it('leaves use space at an unpaired desk and limits each route by its narrowest entry', () => {
  const desk = { ...piece('desk', 'desk', 1.2, 0.65), locked: true }
  const work = input(desk, piece('light', 'lamp', 0.4, 0.4))
  work.solid = [inFront(desk.rect, 0.6)]
  expect(planSpace(work)).toMatchObject({ choices: [], issue: 'fit', item: 'desk' })
  const data = input(sofa)
  data.geometry.walls[0].elements.push({ id: 'door', type: 'eshik', height: 2100, width: 700, position: 550, positionAuto: false })
  expect(planSpace(data).choices.map(c => c.width)).toEqual([0.7, 0.7, 0.7])
  data.geometry.walls[0].elements[0].width = 550
  expect(planSpace(data)).toMatchObject({ choices: [], issue: 'path' })
})

it('applies late GLB measurements once, preserves explicit length and invalidates stale plans', () => {
  useRoomStore.setState({
    catalogFurniture: [{ ...catalog[0], footprint_w: null, footprint_d: null, height_cm: null }],
    furniture: [{ id: 'read', furniture_id: 's', x: 0, y: 0, rotation: 0, scaleOverride: 1.5, lengthCm: 125 }],
  })
  const read = () => plannerSession(useRoomStore.getState())
  const before = read()
  expect(before.input.items[0].estimated).toBe(true)
  measuredFootprints.set('read', { hw: 1.1, hd: 0.45, h: 1.4 })
  expect(before.current()).toBe(false)
  const after = read()
  expect(after.input.items[0]).toMatchObject({ rect: { w: 1.25, d: 0.9 }, h: 1.4, estimated: false })
  expect(after.current()).toBe(true)
  measuredFootprints.set('read', { hw: 1.1, hd: 0.45, h: 1.4, naturalH: 2.9 })
  expect(after.current()).toBe(false)
  expect(planSpace(read().input).issue).toBe('height')
})

it('keeps known catalog dimensions even when no viewable GLB is available', () => {
  useRoomStore.setState({
    catalogFurniture: [{ ...catalog[0], glb_url: null, footprint_w: 120, footprint_d: 80, height_cm: 100 }],
    furniture: [{ id: 'scaled', furniture_id: 's', x: 0, y: 0, rotation: 0, scaleOverride: 1.25 }],
  })
  const { input } = plannerSession(useRoomStore.getState())
  expect(input.items[0]).toMatchObject({ rect: { w: 1.5, d: 1 }, h: 1.25, estimated: false })
})
