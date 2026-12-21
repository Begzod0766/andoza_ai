/**
 * The living room from the screenshot that started this: 4.5 x 3.2 m, the door on one long wall, a
 * window across from it, and a plan asking for a sofa, a dining set, armchairs, a pouf and a wardrobe.
 * The sofa must stand on a wall facing in, nothing may stand on anything else, the way from the door
 * to the sofa must stay open, and whatever did not fit is named in the notice.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import type { RoomGeometry, WallElement } from '@/store/roomStore'
import type { AiDesignPlan, CatalogFurniture } from '@/lib/api'
import { ALL_PARTS, applyDesignPlan } from '../aiDesign'
import { overlaps, roomModel, type Rect } from '../aiDesignLayout'
import { doorEntries, walkable } from '../walkway'

const el = (type: WallElement['type'], width: number, position: number): WallElement =>
  ({ id: `${type}-${position}`, type, width, height: 2000, sill_height: type === 'deraza' ? 900 : 0, position, positionAuto: false }) as WallElement

const ROOM: RoomGeometry = {
  walls: [
    { id: 'A', length: 4500, elements: [el('eshik', 900, 500)] }, { id: 'B', length: 3200, elements: [] },
    { id: 'C', length: 4500, elements: [el('deraza', 1400, 1550)] }, { id: 'D', length: 3200, elements: [] },
  ],
} as RoomGeometry

const item = (id: string, name: string, category: string, w: number, d: number): CatalogFurniture => ({
  id, name_uz: name, category, store_id: null, store_name: null, room_type: null, placement: 'pol',
  price_uzs: null, glb_url: 'x.glb', thumbnail_url: null, footprint_w: w, footprint_d: d,
})
const CATALOG = [
  item('sofa', 'Divan', 'divan', 230, 95), item('table', 'Ovqat stoli', 'stol', 140, 80), item('chair', 'Stul', 'stul', 45, 50),
  item('arm', 'Kreslo', 'kreslo', 75, 75), item('pouf', 'Puf', 'dekor', 50, 50), item('wardrobe', 'Shkaf', 'shkaf', 120, 60),
]
const PLAN: AiDesignPlan = {
  title: 't', summary: '', warnings: [], walls: {}, floor: null, lights: [],
  furniture: [
    { id: 'sofa', name: 'Divan', role: 'sofa' }, { id: 'table', name: 'Ovqat stoli', role: 'dining_table' },
    { id: 'chair', name: 'Stul', role: 'dining_chair' }, { id: 'arm', name: 'Kreslo', role: 'armchair' },
    { id: 'arm', name: 'Kreslo', role: 'armchair' }, { id: 'pouf', name: 'Puf', role: 'decor' },
    { id: 'wardrobe', name: 'Shkaf', role: 'wardrobe' },
  ],
}
const rectOf = (f: { x: number; y: number; rotation: number; furniture_id: string }): Rect => {
  const c = CATALOG.find((i) => i.id === f.furniture_id)!
  return { x: f.x / 1000, z: f.y / 1000, w: c.footprint_w! / 100, d: c.footprint_d! / 100, rotation: f.rotation }
}
const front = (r: Rect): [number, number] => [Math.sin(r.rotation), Math.cos(r.rotation)]

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ geometry: ROOM, lights: [], furniture: [] })
})

describe('the screenshot living room', () => {
  it('stands the sofa with its back on a wall, facing into the room', () => {
    applyDesignPlan(PLAN, ALL_PARTS, CATALOG, 'mehmonxona')
    const sofa = useRoomStore.getState().furniture.find((f) => f.furniture_id === 'sofa')
    expect(sofa).toBeDefined()
    const r = rectOf(sofa!)
    const f = front(r)
    const back: [number, number] = [r.x - f[0] * r.d / 2, r.z - f[1] * r.d / 2]
    const { box } = roomModel(ROOM)
    const gap = Math.min(back[0] - box.minX, box.maxX - back[0], back[1] - box.minZ, box.maxZ - back[1])
    expect(gap).toBeLessThanOrEqual(0.06)
    expect(f[0] * -r.x + f[1] * -r.z).toBeGreaterThan(0)
  })

  it('stands nothing on anything else (a chair may tuck under its table)', () => {
    applyDesignPlan(PLAN, ALL_PARTS, CATALOG, 'mehmonxona')
    const placed = useRoomStore.getState().furniture
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const pair = [placed[i].furniture_id, placed[j].furniture_id].sort().join('+')
        if (pair === 'chair+table') continue
        expect(overlaps(rectOf(placed[i]), rectOf(placed[j]), 0), pair).toBe(false)
      }
    }
  })

  it('keeps a way open from the door to the front of the sofa', () => {
    applyDesignPlan(PLAN, ALL_PARTS, CATALOG, 'mehmonxona')
    const placed = useRoomStore.getState().furniture
    const sofa = rectOf(placed.find((f) => f.furniture_id === 'sofa')!)
    const f = front(sofa)
    const target: [number, number] = [sofa.x + f[0] * (sofa.d / 2 + 0.5), sofa.z + f[1] * (sofa.d / 2 + 0.5)]
    const model = roomModel(ROOM)
    expect(walkable(model, placed.map(rectOf), doorEntries(model), [target])).toBe(true)
  })

  it('fits the dining set beside the lounge with all four chairs, the table turned across; leaves out the armchairs and the wardrobe, and says so', () => {
    const applied = applyDesignPlan(PLAN, ALL_PARTS, CATALOG, 'mehmonxona')
    const placed = useRoomStore.getState().furniture
    const tables = placed.filter((f) => f.furniture_id === 'table')
    expect(tables).toHaveLength(1)
    // Four chairs rank above the table's way round: along the 4.5 m wall only two fit beside the sofa.
    expect(placed.filter((f) => f.furniture_id === 'chair')).toHaveLength(4)
    expect(Math.abs(Math.sin(tables[0].rotation))).toBeCloseTo(1, 5) // long side across the room's long axis
    expect(placed.filter((f) => f.furniture_id === 'wardrobe')).toHaveLength(0)
    expect(placed.filter((f) => f.furniture_id === 'pouf')).toHaveLength(1)
    expect(applied.dropped).toEqual([{ name: 'Kreslo', count: 2, role: 'armchair' }, { name: 'Shkaf', count: 1, role: 'wardrobe' }])
    expect(applied.skipped).toBe(3)
    expect(applied.furniture + applied.skipped).toBe(PLAN.furniture.length - 1 + 4) // the chair line stands for four
  })
})

describe('5 × 4 m production lounge with opposite openings', () => {
  const geometry = {
    walls: [
      { id: 'A', length: 5000, elements: [el('eshik', 900, 500)] },
      { id: 'B', length: 4000, elements: [] },
      { id: 'C', length: 5000, elements: [el('deraza', 1400, 500)] },
      { id: 'D', length: 4000, elements: [] },
    ],
  } as RoomGeometry
  const model = roomModel(geometry)
  beforeEach(() => {
    useRoomStore.getState().resetRoom()
    useRoomStore.setState({ geometry, ceilingHeight: 2700, lights: [], furniture: [] })
  })

  it.each([
    ["Yo'lak mebeli", 267, 49], ['Ish joyi', 253, 92], ['Televizor 1', 297, 32], ['Televizor 2', 351, 43],
  ] as const)('keeps %s out of the window when catalog height is missing', (name, w, d) => {
    const catalog = [{ ...item('cab', name, 'boshqa', w, d), height_cm: null }]
    applyDesignPlan({ ...PLAN, furniture: [{ id: 'cab', name }] }, ALL_PARTS, catalog, 'mehmonxona')
    const [f] = useRoomStore.getState().furniture
    expect(f).toBeDefined()
    const rect = { x: f.x / 1000, z: f.y / 1000, rotation: f.rotation, w: w / 100, d: d / 100 }
    expect(model.clear.some(z => overlaps(rect, z.rect, 0))).toBe(false)
  })

  it('puts a reading lamp next to the sofa, clear of both openings and any existing lamp', () => {
    const plan: AiDesignPlan = { ...PLAN, furniture: [PLAN.furniture[0]], lights: [{ type: 'floor_lamp', zone: 'corner_C_D' }] }
    const seen: Rect[] = []
    for (let i = 0; i < 2; i++) {
      applyDesignPlan(plan, ALL_PARTS, CATALOG, 'mehmonxona')
      const { lights, furniture } = useRoomStore.getState()
      const sofa = rectOf(furniture[0])
      const l = lights.find(l => l.fromDesign)!
      const lamp = { x: (l.xMm - model.offsetMm.x) / 1000, z: (l.zMm - model.offsetMm.z) / 1000, w: 0.4, d: 0.4, rotation: 0 }
      expect(Math.hypot(lamp.x - sofa.x, lamp.z - sofa.z)).toBeLessThan(sofa.w / 2 + 0.45)
      expect([sofa, ...seen, ...model.clear.map(z => z.rect)].some(r => overlaps(lamp, r, 0))).toBe(false)
      seen.push(lamp)
      useRoomStore.setState({ lights: [{ ...l, fromDesign: false }] })
    }
  })

  it('keeps the cabinet doors free and faces the sofa and TV towards one another', () => {
    const catalog = [
      { ...item('sofa', 'Divan Loft', 'divan', 269.1, 110.3), height_cm: 82 },
      item('tv', 'Televizor 1', 'boshqa', 210, 40),
      item('cab', 'Kiyim shkafi', 'boshqa', 100, 55),
    ]
    const plan: AiDesignPlan = {
      ...PLAN, furniture: catalog.map(c => ({ id: c.id, name: c.name_uz, role: 'decor' })),
      lights: [{ type: 'floor_lamp', zone: 'corner_A_B' }],
    }
    applyDesignPlan(plan, ALL_PARTS, catalog, 'mehmonxona')
    const { furniture, lights } = useRoomStore.getState()
    const [sofa, tv, cab] = catalog.map(c => {
      const f = furniture.find(f => f.furniture_id === c.id)!
      return { x: f.x / 1000, z: f.y / 1000, rotation: f.rotation, w: c.footprint_w! / 100, d: c.footprint_d! / 100 }
    })
    for (const [from, to] of [[sofa, tv], [tv, sofa]]) {
      const [fx, fz] = front(from)
      const dx = to.x - from.x, dz = to.z - from.z
      expect(fx * dx + fz * dz).toBeGreaterThan(0.7 * Math.hypot(dx, dz))
    }
    const [fx, fz] = front(cab)
    expect(-cab.x * fx - cab.z * fz).toBeGreaterThan(0)
    const backX = cab.x - fx * cab.d / 2, backZ = cab.z - fz * cab.d / 2
    expect(Math.min(2.5 - Math.abs(backX), 2 - Math.abs(backZ))).toBeLessThan(0.06)
    const clear = { ...cab, x: cab.x + fx * (cab.d + 0.7) / 2, z: cab.z + fz * (cab.d + 0.7) / 2, d: 0.7 }
    const [l] = lights
    const lamp = { x: (l.xMm - model.offsetMm.x) / 1000, z: (l.zMm - model.offsetMm.z) / 1000, w: 0.4, d: 0.4, rotation: 0 }
    expect([sofa, tv, lamp].some(r => overlaps(clear, r, 0))).toBe(false)
  })
})
