/**
 * The AI design and the user's own models: one that stands in the room takes the floor it is drawn on, not
 * the 0.9 x 0.7 m assumed of a piece nothing is known of, and one on the wall or the ceiling takes none.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiDesignPlan, CatalogFurniture, Room } from '@/lib/api'
import { useRoomStore, type PlacedFurniture, type RoomGeometry, type UserFurnitureEntry } from '@/store/roomStore'

const api = vi.hoisted(() => ({ getRooms: vi.fn(), updateRoom: vi.fn() }))
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<object>()), ...api }))

import { ALL_PARTS, applyDesignPlan, designRoomState, type OwnSizes, type RoomDesign } from '../aiDesign'
import { overlaps, type Rect } from '../aiDesignLayout'
import { applyToOtherRooms } from '../applyToRooms'

/** 5 x 4 m; the store's millimetres are centred on the room. */
const ROOM = {
  walls: [5000, 4000, 5000, 4000].map((length, i) => ({ id: String(i), length, elements: [] })),
  vertices: [[0, 0], [5000, 0], [5000, 4000], [0, 4000]],
} as unknown as RoomGeometry

const SOFA = {
  id: 'sofa', name_uz: 'Divan', category: 'divan', store_id: null, store_name: null, room_type: 'mehmonxona', placement: 'pol',
  price_uzs: null, glb_url: 'x.glb', thumbnail_url: null, footprint_w: 200, footprint_d: 90, height_cm: 80, styles: [],
} as unknown as CatalogFurniture
const PLAN: AiDesignPlan = {
  title: 'T', summary: 's', warnings: [], walls: {}, floor: null, lights: [], furniture: [{ id: 'sofa', name: 'Divan' }],
}
const EMPTY: RoomDesign = { designState: {} as RoomDesign['designState'], furniture: [], lights: [] }

const ROW = { w: 2.4, d: 0.6, h: 0.9 }
const SIZES: OwnSizes = new Map([['row', ROW]])
const row = (x: number, y: number, rotation: number, over: Partial<PlacedFurniture> = {}): PlacedFurniture =>
  ({ id: 'mine', furniture_id: 'row', name: 'Oshxona qatori', x, y, rotation, ...over })
/** The row with its back on each wall in turn, in the middle of it and towards either end. */
const ON_WALLS = [-1, 0, 1].flatMap((k) => [
  row(k * 1300, -1700, 0), row(k * 1300, 1700, Math.PI), row(-2200, k * 800, Math.PI / 2), row(2200, k * 800, -Math.PI / 2),
])
const rectOf = (f: PlacedFurniture, size: { w: number; d: number }): Rect =>
  ({ x: f.x / 1000, z: f.y / 1000, w: size.w, d: size.d, rotation: f.rotation })
const sofaIn = (furniture: PlacedFurniture[]) => furniture.find((f) => f.furniture_id === 'sofa')
const hitsSofa = (furniture: PlacedFurniture[], own: PlacedFurniture, size: { w: number; d: number } = ROW) => {
  const sofa = sofaIn(furniture)
  return !!sofa && overlaps(rectOf(sofa, { w: 2, d: 0.9 }), rectOf(own, size), 0)
}
const design = (own: PlacedFurniture, sizes?: OwnSizes, over: Partial<AiDesignPlan> = {}) =>
  designRoomState({ ...EMPTY, furniture: [own] }, ROOM, { ...PLAN, ...over }, ALL_PARTS, [SOFA], 'mehmonxona', 2700, {}, sizes)

describe("the AI's furniture", () => {
  it("keeps off the user's own model, at any wall", () => {
    const placed = ON_WALLS.map((own) => ({ own, next: design(own, SIZES).furniture }))
    expect(placed.filter(({ next }) => sofaIn(next)).length).toBeGreaterThan(6) // it was not just left out
    expect(placed.filter(({ own, next }) => hitsSofa(next, own)).map(({ own }) => [own.x, own.y])).toEqual([])
    // What this is for: with the size unknown, it stood in the row.
    expect(ON_WALLS.some((own) => hitsSofa(design(own).furniture, own))).toBe(true)
  })

  it('takes the floor the model is drawn on: scaled by hand, and brought down under the ceiling', () => {
    // As made it fills the room; as the user scaled it, 20 x 17 cm, a sofa has all the room it needs.
    const small: OwnSizes = new Map([['row', { w: 6, d: 5, h: 0.9 }]])
    expect(sofaIn(design(row(0, 0, 0), small).furniture)).toBeUndefined()
    expect(sofaIn(design(row(0, 0, 0, { scaleOverride: 0.033 }), small).furniture)).toBeDefined()
    // 50 m tall, so drawn 2.68 m: its footprint goes down by the same.
    const tall: OwnSizes = new Map([['row', { w: 6, d: 5, h: 50 }]])
    expect(sofaIn(design(row(0, 0, 0), tall).furniture)).toBeDefined()
  })

  it.each<[string, Partial<PlacedFurniture>]>([
    ['hung on the wall', { wallId: '0', elevationMm: 1400 }],
    ['hung from the ceiling', { onCeiling: true }],
  ])('stands where it would with no model there, under one %s', (_how, over) => {
    const bare = designRoomState(EMPTY, ROOM, PLAN, ALL_PARTS, [SOFA], 'mehmonxona', 2700)
    for (const own of ON_WALLS) {
      const sofa = sofaIn(design({ ...own, ...over }, SIZES).furniture)
      expect(sofa && [sofa.x, sofa.y, sofa.rotation]).toEqual([bare.furniture[0].x, bare.furniture[0].y, bare.furniture[0].rotation])
    }
  })

  it('and its floor lamp: clear of a model on the floor, free under one on the wall', () => {
    const lights: AiDesignPlan['lights'] = [{ type: 'floor_lamp', zone: 'corner_0_1' }]
    const roomy: OwnSizes = new Map([['row', { w: 6, d: 5, h: 0.9 }]]) // as big as the room
    expect(design(row(0, 0, 0), roomy, { furniture: [], lights }).applied.droppedLights).toEqual([{ type: 'floor_lamp', count: 1 }])
    expect(design(row(0, 0, 0, { wallId: '0', elevationMm: 1400 }), roomy, { furniture: [], lights }).applied.droppedLights).toEqual([])
  })
})

describe('the shelf is where the sizes come from', () => {
  const entry: UserFurnitureEntry = {
    id: 'row', name: 'Oshxona qatori', emoji: '📦', blobId: 'row', modelPath: '', scale: 1, sizeM: ROW, hasTextures: false,
  }
  beforeEach(() => {
    useRoomStore.getState().resetRoom()
    useRoomStore.setState({ userFurniture: [entry], geometry: ROOM, ceilingHeight: 2700 })
  })

  it('in the open room', () => {
    for (const own of ON_WALLS) {
      useRoomStore.setState({ furniture: [own] })
      applyDesignPlan(PLAN, ALL_PARTS, [SOFA], 'mehmonxona')
      expect(hitsSofa(useRoomStore.getState().furniture, own)).toBe(false)
    }
  })

  it("and in the apartment's other rooms", async () => {
    const room = (own: PlacedFurniture, i: number) => ({
      id: `r${i}`, apartment_id: 'apt', name: 'Zal', room_type: 'mehmonxona', ceiling_h: 2.7, updated_at: 'read',
      geometry: { walls: ROOM.walls.map((w) => ({ id: w.id, length: w.length / 1000, elements: [] })), vertices: [[0, 0], [5, 0], [5, 4], [0, 4]] },
      state: { furniture: [own] },
    }) as unknown as Room
    api.getRooms.mockResolvedValue(ON_WALLS.map(room))
    api.updateRoom.mockImplementation(async (id: string) => ({ id, updated_at: 'written' }))
    const { outcomes } = await applyToOtherRooms({
      aptId: 'apt', currentRoomId: 'open', source: { kind: 'preset', id: 'skandinav' }, parts: ALL_PARTS, catalog: [SOFA],
    })
    expect(outcomes.every((o) => o.status === 'applied')).toBe(true)
    const written = ON_WALLS.map((own, i) => {
      const furniture = api.updateRoom.mock.calls.find(([id]) => id === `r${i}`)![1].state.furniture as PlacedFurniture[]
      return { own, furniture }
    })
    expect(written.filter(({ furniture }) => sofaIn(furniture)).length).toBeGreaterThan(6)
    expect(written.filter(({ own, furniture }) => hitsSofa(furniture, own)).map(({ own }) => [own.x, own.y])).toEqual([])
  })
})
