/**
 * Scanned pieces are the owner's own («Sizniki»): a design keeps the ones that stay, builds around them,
 * adds no second sofa or bed, and frees the space and role of ones taken out or swapped.
 */
import { describe, it, expect } from 'vitest'
import type { AiDesignPlan, CatalogFurniture } from '@/lib/api'
import type { PlacedFurniture, RoomGeometry } from '@/store/roomStore'
import { ALL_PARTS, designRoomState, type RoomDesign } from '../aiDesign'
import { ONE_PER_ROOM_ROLES } from '../aiDesign'

const ROOM: RoomGeometry = {
  walls: [
    { id: '0', length: 5000, elements: [] },
    { id: '1', length: 4000, elements: [] },
    { id: '2', length: 5000, elements: [] },
    { id: '3', length: 4000, elements: [] },
  ],
  vertices: [[0, 0], [5000, 0], [5000, 4000], [0, 4000]],
} as unknown as RoomGeometry

const item = (id: string, name: string, category: string, w: number, d: number, h: number, room = 'mehmonxona'): CatalogFurniture => ({
  id, name_uz: name, category, store_id: null, store_name: null, room_type: room, placement: 'pol',
  price_uzs: null, glb_url: 'x.glb', thumbnail_url: null, footprint_w: w, footprint_d: d, height_cm: h,
} as CatalogFurniture)

const catalog = [
  item('sofa', 'Диван DIOUS Grey', 'divan', 200, 90, 80),
  item('table', 'Jurnal stol PAPUA 1', 'stol', 100, 60, 45),
  item('bed', 'Krovat Luna', 'karavot', 200, 160, 90, 'yotoqxona'),
  item('nstand', 'Tumbochka Mini', 'tumba', 45, 40, 50, 'yotoqxona'),
]

const EMPTY: RoomDesign = { designState: {} as RoomDesign['designState'], furniture: [], lights: [] }
const plan = (ids: string[]): AiDesignPlan => ({
  title: 'T', summary: 's', warnings: [], walls: {}, floor: null, lights: [],
  furniture: ids.map((id) => ({ id, name: catalog.find((c) => c.id === id)!.name_uz })),
})
const ownedSofa = (extra: Partial<PlacedFurniture> = {}): PlacedFurniture =>
  ({ id: 'own-sofa', furniture_id: 'sofa', name: 'Диван DIOUS Grey', x: 2500, y: 2000, rotation: 0, owned: true, scanIndex: 0, ...extra }) as PlacedFurniture
const ownedBed = (extra: Partial<PlacedFurniture> = {}): PlacedFurniture =>
  ({ id: 'own-bed', furniture_id: 'bed', name: 'Krovat Luna', x: 0, y: 0, rotation: 0, owned: true, scanIndex: 1, ...extra }) as PlacedFurniture

const design = (furniture: PlacedFurniture[], ids: string[], roomType = 'mehmonxona') =>
  designRoomState({ ...EMPTY, furniture }, ROOM, plan(ids), ALL_PARTS, catalog, roomType, 2700)

describe('a design in a room with scanned (owned) pieces', () => {
  it('exports the one-per-room roles', () => {
    expect([...ONE_PER_ROOM_ROLES]).toEqual(['sofa', 'bed'])
  })

  it('no second sofa when an owned sofa stays', () => {
    const next = design([ownedSofa()], ['sofa', 'table'])
    expect(next.furniture.filter((f) => f.furniture_id === 'sofa')).toHaveLength(1)
    expect(next.furniture.find((f) => f.furniture_id === 'sofa')!.id).toBe('own-sofa')
    expect(next.furniture.some((f) => f.furniture_id === 'table' && f.fromDesign)).toBe(true)
    expect(next.applied.dropped.some((d) => d.role === 'sofa')).toBe(true)
  })

  it('a removed owned sofa frees its space and its role', () => {
    const next = design([ownedSofa({ removed: true })], ['sofa', 'table'])
    expect(next.furniture.some((f) => f.furniture_id === 'sofa' && f.fromDesign)).toBe(true)
    const next2 = design([ownedSofa({ replacedBy: 'x' })], ['sofa'])
    expect(next2.furniture.some((f) => f.furniture_id === 'sofa' && f.fromDesign)).toBe(true)
  })

  it('owned items survive applying a design', () => {
    const next = design([ownedSofa(), ownedSofa({ id: 'own-gone', removed: true, scanIndex: 2 })], ['table'])
    expect(next.furniture.map((f) => f.id)).toEqual(expect.arrayContaining(['own-sofa', 'own-gone']))
    const kept = next.furniture.find((f) => f.id === 'own-sofa')!
    expect(kept.owned).toBe(true)
    expect(kept.x).toBe(2500)
  })

  it('new pieces do not overlap an owned bed', () => {
    const next = design([ownedBed()], ['bed', 'nstand'], 'yotoqxona')
    expect(next.furniture.filter((f) => f.furniture_id === 'bed')).toHaveLength(1)
    const stand = next.furniture.find((f) => f.furniture_id === 'nstand')
    expect(stand).toBeDefined()
    // bed 2000 x 1600 in the middle of the room (store mm are centred on the room); stand 450 x 400
    const clearX = Math.abs(stand!.x) >= 1000 + 225
    const clearY = Math.abs(stand!.y) >= 800 + 200
    expect(clearX || clearY).toBe(true)
  })

  it('a floor lamp does not keep off an owned piece that is removed', () => {
    // A piece as big as the room: while it stands, no corner is clear for a lamp.
    const huge = item('huge', 'Shkaf katta', 'shkaf', 600, 500, 200)
    const lampPlan: AiDesignPlan = { ...plan([]), lights: [{ type: 'floor_lamp', zone: 'corner_0_1' }] }
    const run = (extra: Partial<PlacedFurniture>) => designRoomState(
      { ...EMPTY, furniture: [{ id: 'own-huge', furniture_id: 'huge', name: 'Shkaf katta', x: 0, y: 0, rotation: 0, owned: true, ...extra } as PlacedFurniture] },
      ROOM, lampPlan, ALL_PARTS, [...catalog, huge], 'mehmonxona', 2700)
    expect(run({}).applied.droppedLights).toEqual([{ type: 'floor_lamp', count: 1 }])
    const next = run({ removed: true })
    expect(next.applied.droppedLights).toEqual([])
    expect(next.lights.filter((l) => l.type === 'floor_lamp')).toHaveLength(1)
  })
})
