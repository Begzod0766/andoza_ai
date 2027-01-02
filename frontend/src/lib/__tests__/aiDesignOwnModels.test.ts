/**
 * The AI design and the user's own models: one that stands in the room takes the floor it is drawn on, not
 * the 0.9 x 0.7 m assumed of a piece nothing is known of. Under one on the wall or the ceiling the floor is
 * free for what stays below its bottom edge, and one that is a rug is furniture to nobody.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiDesignPlan, CatalogFurniture, Room } from '@/lib/api'
import { useRoomStore, type PlacedFurniture, type RoomGeometry, type UserFurnitureEntry } from '@/store/roomStore'

const api = vi.hoisted(() => ({ getRooms: vi.fn(), updateRoom: vi.fn() }))
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<object>()), ...api }))

import { ALL_PARTS, applyDesignPlan, designRoomState, type RoomDesign } from '../aiDesign'
import { overlaps, rectBounds, type Rect } from '../aiDesignLayout'
import { applyToOtherRooms } from '../applyToRooms'
import { storageFront } from '../furnitureGroups'
import { lightType } from '../lightCatalog'
import { overheadZone, type OwnModels } from '../ownModels'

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
const SIZES: OwnModels = new Map([['row', ROW]])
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
const design = (own: PlacedFurniture, sizes?: OwnModels, over: Partial<AiDesignPlan> = {}) =>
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
    const small: OwnModels = new Map([['row', { w: 6, d: 5, h: 0.9 }]])
    expect(sofaIn(design(row(0, 0, 0), small).furniture)).toBeUndefined()
    expect(sofaIn(design(row(0, 0, 0, { scaleOverride: 0.033 }), small).furniture)).toBeDefined()
    // 50 m tall, so drawn 2.68 m: its footprint goes down by the same.
    const tall: OwnModels = new Map([['row', { w: 6, d: 5, h: 50 }]])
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
    const roomy: OwnModels = new Map([['row', { w: 6, d: 5, h: 0.9 }]]) // as big as the room
    expect(design(row(0, 0, 0), roomy, { furniture: [], lights }).applied.droppedLights).toEqual([{ type: 'floor_lamp', count: 1 }])
    const under = (elevationMm: number) => design(row(0, 0, 0, { wallId: '0', elevationMm }), roomy, { furniture: [], lights }).applied.droppedLights
    expect(under(lightType('floor_lamp').sizeM.h * 1000 + 50)).toEqual([])
    expect(under(1400)).toEqual([{ type: 'floor_lamp', count: 1 }]) // the lamp is 1.65 m: it would go through
  })
})

describe('under an own model on the wall', () => {
  const wardrobe = (height_cm: number | null, over: Partial<CatalogFurniture> = {}) =>
    ({ ...SOFA, id: 'ward', name_uz: 'Kiyim shkafi', category: 'shkaf', footprint_w: 180, footprint_d: 60, height_cm, ...over }) as CatalogFurniture
  const at = (wall: string, elevationMm: number) => {
    const own = { '0': row(0, -1700, 0), '1': row(2200, 0, -Math.PI / 2), '2': row(0, 1700, Math.PI), '3': row(-2200, 0, Math.PI / 2) }[wall]!
    return { ...own, wallId: wall, elevationMm }
  }
  /** As wide as the wall, so that whatever goes to that wall goes under it. */
  const wide: OwnModels = new Map([['row', { w: 4, d: 0.6, h: 0.7 }]])
  const WALLS = ['0', '1', '2', '3']
  const put = (piece: CatalogFurniture, own: PlacedFurniture, sizes = wide) => {
    const next = designRoomState({ ...EMPTY, furniture: [own] }, ROOM, { ...PLAN, furniture: [{ id: piece.id, name: piece.name_uz }] }, ALL_PARTS, [piece], 'mehmonxona', 2700, {}, sizes)
    const f = next.furniture.find((x) => x.furniture_id === piece.id)
    return f && { f, hit: overlaps(rectOf(f, { w: piece.footprint_w! / 100, d: piece.footprint_d! / 100 }), rectOf(own, sizes.get('row')!), 0) }
  }

  it('stands nothing that is as tall as its bottom edge', () => {
    for (const elevationMm of [1150, 1400, 1900]) for (const wall of WALLS) expect(put(wardrobe(190), at(wall, elevationMm))).toMatchObject({ hit: false })
    // What this is for: one of these walls is where it goes when what hangs there is out of its reach.
    expect(WALLS.some((wall) => put(wardrobe(190), at(wall, 1950))!.hit)).toBe(true)
  })

  it('nor a tall piece whose height the catalog does not have', () => {
    for (const wall of WALLS) expect(put(wardrobe(null), at(wall, 1400))).toMatchObject({ hit: false })
  })

  it('nor a sofa, when it hangs lower than that is high, its height known or not', () => {
    for (const height_cm of [80, null]) for (const wall of WALLS) expect(put({ ...SOFA, height_cm }, at(wall, 600))).toMatchObject({ hit: false })
    expect(WALLS.some((wall) => put({ ...SOFA, height_cm: null }, at(wall, 1400))!.hit)).toBe(true)
  })

  it('stands the piece where the model is drawn to be, brought down when it would reach through the ceiling', () => {
    // Saved with its bottom at 2.3 m, 0.7 m tall: drawn from 2 m, which the wardrobe reaches.
    for (const wall of WALLS) expect(put(wardrobe(220), at(wall, 2300))).toMatchObject({ hit: false })
  })

  it('there is no floor at all when it hangs near the floor: all is laid out as round one that stands there', () => {
    // 4 x 3 m: with the floor under it free, the way to a bed's side would go through there.
    const room = { walls: [4000, 3000, 4000, 3000].map((length, i) => ({ id: String(i), length, elements: [] })), vertices: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]] } as unknown as RoomGeometry
    const bed = { ...SOFA, id: 'bed', name_uz: 'Karavot', category: 'karavot', room_type: null, footprint_w: 160, footprint_d: 200, height_cm: 100 } as CatalogFurniture
    const where = (own: PlacedFurniture) => designRoomState({ ...EMPTY, furniture: [own] }, room, { ...PLAN, furniture: [{ id: 'bed', name: 'Karavot' }] }, ALL_PARTS, [bed], 'yotoqxona', 2700, {}, new Map([['row', { w: 3, d: 0.6, h: 0.7 }]]))
      .furniture.slice(1).map((f) => [f.furniture_id, f.x, f.y, f.rotation])
    const standing = [row(0, -1200, 0), row(1700, 0, -Math.PI / 2), row(0, 1200, Math.PI), row(-1700, 0, Math.PI / 2)]
    for (const wall of WALLS) {
      const own = standing[Number(wall)]
      expect(where({ ...own, wallId: wall, elevationMm: 200 })).toEqual(where(own))
      expect(where(own)).toHaveLength(1)
    }
  })

  it('a rug goes under it, however low', () => {
    const rug = { ...SOFA, id: 'rug', name_uz: 'Gilam', category: 'gilam', footprint_w: 400, footprint_d: 300, height_cm: null } as CatalogFurniture
    expect(put(rug, at('0', 500))).toMatchObject({ hit: true })
  })

  it('from the ceiling: free as far down as it reaches', () => {
    const lamp: OwnModels = new Map([['row', { w: 5, d: 4, h: 0.6 }]]) // all over the room, from 2.1 m up
    const own = row(0, 0, 0, { onCeiling: true })
    expect(put(wardrobe(200), own, lamp)).toMatchObject({ hit: true })
    expect(put(wardrobe(220), own, lamp)).toBeUndefined()
  })
})

describe('a shop product in the room, sold still or since withdrawn', () => {
  // A withdrawn one is not in the catalog, as an own model is not, and not the user's: nothing says how big it is.
  const shop = (own: PlacedFurniture) => ({ ...own, furniture_id: 'shop', name: 'Devor javoni' })
  const LAMP = { lights: [{ type: 'floor_lamp', zone: 'corner_0_1' }] } as unknown as Partial<AiDesignPlan>
  const goods = (id: string, name_uz: string, category: string, [footprint_w, footprint_d, height_cm]: number[], over: Partial<CatalogFurniture> = {}) =>
    ({ ...SOFA, id, name_uz, category, room_type: null, footprint_w, footprint_d, height_cm, ...over }) as CatalogFurniture
  const CHANDELIER = goods('lamp', 'Qandil', 'lampa', [70, 70, 60], { placement: 'shift' })

  /** One on a wall that is sold, one with no height in the catalog, one of the app's own, and a withdrawn one. */
  const ON_WALL: Array<[string, CatalogFurniture[]]> = [
    ['sold', [goods('shop', 'Devor javoni', 'shkaf', [90, 30, 60], { placement: 'devor', store_id: 'x' })]],
    ['sold, no height', [goods('shop', 'Oyna', 'dekor', [90, 5, 0], { placement: 'devor', store_id: 'x', height_cm: null })]],
    ["the app's own", [goods('shop', 'Oyna', 'dekor', [90, 5, 60], { placement: 'devor' })]],
    ['withdrawn', []],
  ]

  it.each(ON_WALL)('on a wall, %s: it takes no floor, unless it hangs low', (_how, sold) => {
    const where = (list: PlacedFurniture[], shops = sold) => {
      const next = designRoomState({ ...EMPTY, furniture: list }, ROOM, { ...PLAN, ...LAMP }, ALL_PARTS, [SOFA, ...shops], 'mehmonxona', 2700, {}, SIZES)
      const sofa = sofaIn(next.furniture)
      return [sofa && [sofa.x, sofa.y, sofa.rotation], next.lights.map((l) => [l.xMm, l.zMm])]
    }
    const bare = where([]), standing = (own: PlacedFurniture) => where([shop(own)], sold.map((g) => ({ ...g, placement: 'pol' })))
    for (const own of [...ON_WALLS, row(1320, -1650, 0)]) { // the last one is where the floor lamp goes
      const at = (elevationMm: number) => where([shop({ ...own, wallId: '0', elevationMm })])
      expect(at(1700)).toEqual(bare) // over the floor lamp too, which is 1.65 m
      expect(at(300)).toEqual(standing(own))
    }
    expect(ON_WALLS.some((own) => JSON.stringify(standing(own)[0]) !== JSON.stringify(bare[0]))).toBe(true)
    expect(standing(row(1320, -1650, 0))[1]).not.toEqual(bare[1])
  })

  it.each(ON_WALL)('on a wall, %s: nothing that reaches up to it stands under it', (_how, sold) => {
    const wide = sold.map((g) => ({ ...g, footprint_w: 400 })), scale = sold.length ? {} : { scaleOverride: 4.4 } // as wide as the wall
    const WALLS = [row(0, -1700, 0), row(2200, 0, -Math.PI / 2), row(0, 1700, Math.PI), row(-2200, 0, Math.PI / 2)]
    const under = (height_cm: number) => WALLS.map((own, wall) => {
      const ward = goods('ward', 'Kiyim shkafi', 'shkaf', [180, 60, height_cm])
      const next = designRoomState({ ...EMPTY, furniture: [shop({ ...own, ...scale, wallId: String(wall), elevationMm: 1500 })] }, ROOM,
        { ...PLAN, furniture: [{ id: 'ward', name: 'Kiyim shkafi' }] }, ALL_PARTS, [ward, ...wide], 'mehmonxona', 2700)
      const at = next.furniture.find((f) => f.furniture_id === 'ward')
      return !!at && overlaps(rectOf(at, { w: 1.8, d: 0.6 }), rectOf(own, { w: 3.9, d: 0.6 }), 0)
    })
    expect(under(230)).toEqual([false, false, false, false])
    expect(under(145)).toContain(true)
  })

  // A mirror over the head of it took the floor there, as the chandelier did: the design left out the bed.
  it.each(ON_WALL)("on a wall, %s: the bed stands where it would with none there", (_how, sold) => {
    const set = [goods('bed', 'Karavot', 'karavot', [160, 205, 100]), goods('ns', 'Tumbochka', 'boshqa', [45, 40, 50])]
    for (const [w, d] of [[3000, 2600], [3600, 3200], [4200, 3600]]) {
      const room = { walls: [w, d, w, d].map((length, i) => ({ id: String(i), length, elements: [] })), vertices: [[0, 0], [w, 0], [w, d], [0, d]] } as unknown as RoomGeometry
      const plan = { ...PLAN, furniture: set.map((g) => ({ id: g.id, name: g.name_uz })) }
      const where = (list: PlacedFurniture[]) => {
        const next = designRoomState({ ...EMPTY, furniture: list }, room, plan, ALL_PARTS, [...set, ...sold], 'yotoqxona', 2700)
        return [next.applied.dropped, next.applied.missingBed, next.furniture.slice(list.length).map((f) => [f.furniture_id, f.x, f.y, f.rotation])]
      }
      const none = where([])
      expect(none[2]).toContainEqual(expect.arrayContaining(['bed']))
      for (const [wall, x, y, rotation] of [['0', 0, -d / 2, 0], ['1', w / 2, 0, -Math.PI / 2], ['2', 0, d / 2, Math.PI], ['3', -w / 2, 0, Math.PI / 2]] as const) {
        expect(where([{ id: 'mine', furniture_id: 'shop', name: 'Oyna', x, y, rotation, wallId: wall, elevationMm: 1200 }])).toEqual(none)
      }
    }
  })

  it('the floor under a thin one goes 12 cm into the room from its wall, and no wider than it is', () => {
    const at = (off: number): [string, number, number, number][] =>
      [['0', 400, -2000 + off, 0], ['1', 2500 - off, 300, -Math.PI / 2], ['2', -400, 2000 - off, Math.PI], ['3', -2500 + off, -300, Math.PI / 2]]
    const box = (d: number) => at(d * 500).map(([wallId, x, y, rotation]) => {
      const f: PlacedFurniture = { id: 'm', furniture_id: 'shop', name: 'Oyna', x, y, rotation, wallId, elevationMm: 1200 }
      const b = rectBounds(overheadZone(f, rectOf(f, { w: 0.5, d }), 0.7, ROOM, 2700)!.rect)
      return [b.minX, b.maxX, b.minZ, b.maxZ].map((v) => Math.round(v * 1000))
    })
    const reach = (mm: number) => [[150, 650, -2000, -2000 + mm], [2500 - mm, 2500, 50, 550], [-650, -150, 2000 - mm, 2000], [-2500, -2500 + mm, -550, -50]]
    expect(box(0.026)).toEqual(reach(120))
    expect(box(0.3)).toEqual(reach(300)) // a deep one is in the way by itself
  })

  describe('a kitchen, where the table is placed before the set', () => {
    const SET = goods('kit', 'Oshxona garnituri', 'oshxona', [240, 60, 220])
    const KITCHEN = [SET, goods('fr', 'Muzlatgich', 'boshqa', [60, 65, 185]), goods('din', 'Ovqat stoli', 'stol', [120, 75, 75]), goods('ch', 'Stul', 'stul', [45, 50, 90])]
    const kitchen = (w: number, d: number, door: [number, number], window: [number, number]) => ({
      walls: [w, d, w, d].map((length, i) => ({ id: 'ABCD'[i], length, elements: [
        ...(door[0] === i ? [{ id: 'd', type: 'eshik', width: 800, height: 2050, sill_height: 0, position: door[1] }] : []),
        ...(window[0] === i ? [{ id: 'w', type: 'deraza', width: 1400, height: 1400, sill_height: 900, position: window[1] }] : []),
      ] })), vertices: [[0, 0], [w, 0], [w, d], [0, d]],
    }) as unknown as RoomGeometry
    const lay = (room: RoomGeometry, sold: CatalogFurniture[], list: PlacedFurniture[]) => {
      const next = designRoomState({ ...EMPTY, furniture: list }, room, { ...PLAN, furniture: KITCHEN.map((g) => ({ id: g.id, name: g.name_uz })) }, ALL_PARTS, [...KITCHEN, ...sold], 'oshxona', 2700)
      return { applied: next.applied, added: next.furniture.slice(list.length) }
    }
    const mirror = (x: number, y: number, rotation: number, wallId: string): PlacedFurniture => ({ id: 'mine', furniture_id: 'shop', name: 'Oyna', x, y, rotation, wallId, elevationMm: 1600 })

    it.each(ON_WALL)('the set is not lost to what hangs on the wall it would go to, %s', (_how, sold) => {
      const room = kitchen(4000, 2700, [0, 436], [3, 1150]), on = mirror(1990, 536, -Math.PI / 2, 'B')
      const none = lay(room, sold, []), { added, applied } = lay(room, sold, [on])
      const ids = (list: PlacedFurniture[]) => list.map((f) => f.furniture_id).sort()
      expect(none.added.find((f) => f.furniture_id === 'kit')!.x).toBeGreaterThan(1600) // on that wall
      expect(ids(added)).toEqual(ids(none.added))
      expect([applied.furniture, applied.skipped, applied.dropped]).toEqual([none.applied.furniture, none.applied.skipped, none.applied.dropped])
      const rect = (f: PlacedFurniture) => { const c = KITCHEN.find((g) => g.id === f.furniture_id)!; return rectOf(f, { w: c.footprint_w! / 100, d: c.footprint_d! / 100 }) }
      const set = added.find((f) => f.furniture_id === 'kit')!
      expect(overlaps(rect(set), rectOf(on, { w: 0.9, d: 0.7 }), 0)).toBe(false)
      // Nothing else is put into it or before its doors.
      for (const f of added) if (f !== set) expect([f.furniture_id, [rect(set), storageFront(rect(set))].some((r) => overlaps(rect(f), r, 0))]).toEqual([f.furniture_id, false])
    })

    // What stands at a wall is 4 cm off it: a mirror thinner than that was never in its way, and the fridge hid it.
    it('a thin mirror is not covered by what stands at its wall', () => {
      const room = kitchen(4446, 3004, [2, 63], [-1, 0]), thin = goods('shop', "Ko'zgu", 'boshqa', [48.6, 2.6, 74.4], { placement: 'devor', store_id: 'x' })
      const on = (elevationMm: number) => lay(room, [thin], [{ ...mirror(-1806, -1489, 0, 'A'), elevationMm }]).added
      const before = (f: PlacedFurniture, w: number, h: number, bottom: number) => f.y < 0 && h > bottom && Math.abs(f.x + 1806) < (w + 486) / 2
      const fridge = lay(room, [thin], []).added.find((f) => f.furniture_id === 'fr')!
      expect(before(fridge, 600, 1850, 1241)).toBe(true) // where it goes with nothing there
      const added = on(1241)
      expect(added.map((f) => f.furniture_id).sort()).toEqual(['ch', 'ch', 'ch', 'ch', 'din', 'fr', 'kit'])
      expect(added.filter((f) => f.furniture_id === 'fr' && before(f, 600, 1850, 1241))).toEqual([])
      expect(on(1900).find((f) => f.furniture_id === 'fr')).toMatchObject({ x: fridge.x, y: fridge.y }) // it hangs over the fridge
    })

    it('a set the table leaves no wall with nothing hung there is left out as ever', () => {
      const room = kitchen(4600, 2500, [3, 1231], [0, 2510])
      const none = lay(room, [], []), on = lay(room, ON_WALL[0][1], [mirror(-384, 1240, Math.PI, 'C')])
      expect(none.added.map((f) => f.furniture_id)).not.toContain('kit')
      expect(on.added.map((f) => [f.furniture_id, f.x, f.y])).toEqual(none.added.map((f) => [f.furniture_id, f.x, f.y]))
    })
  })

  // The chandelier in the middle of a bedroom took the floor there: the design left out the bed and what stands beside it.
  it.each<[string, string, CatalogFurniture[]]>([
    ['bed', 'yotoqxona', [goods('bed', 'Karavot', 'karavot', [160, 205, 100]), goods('ns', 'Tumbochka', 'boshqa', [45, 40, 50]), goods('ward', 'Kiyim shkafi', 'shkaf', [180, 60, 230])]],
    ['coffee table', 'mehmonxona', [goods('so', 'Divan', 'divan', [220, 95, 80]), goods('ct', 'Jurnal stoli', 'stol', [90, 55, 40]), goods('tv', 'TV tumba', 'tv', [160, 40, 50])]],
  ])('on the ceiling: the %s stands where it would with none there', (_what, roomType, set) => {
    for (const [w, d] of [[3600, 3200], [4200, 3600], [5000, 4000]]) {
      const room = { walls: [w, d, w, d].map((length, i) => ({ id: String(i), length, elements: [] })), vertices: [[0, 0], [w, 0], [w, d], [0, d]] } as unknown as RoomGeometry
      const plan = { ...PLAN, furniture: set.map((g) => ({ id: g.id, name: g.name_uz })) }
      const where = (own: PlacedFurniture[], catalog: CatalogFurniture[]) => {
        const next = designRoomState({ ...EMPTY, furniture: own }, room, plan, ALL_PARTS, catalog, roomType, 2700)
        return [next.applied.dropped, next.furniture.slice(own.length).map((f) => [f.furniture_id, f.x, f.y, f.rotation])]
      }
      const lamp: PlacedFurniture = { id: 'mine', furniture_id: 'lamp', name: 'Qandil', x: 0, y: 0, rotation: 0, onCeiling: true }
      const none = where([], [...set, CHANDELIER])
      expect(none[1].length).toBeGreaterThan(1)
      expect(where([lamp], [...set, CHANDELIER])).toEqual(none)
      expect(where([lamp], set)).toEqual(where([], set))
    }
  })

  it('on the ceiling: nothing that reaches up to it stands under it', () => {
    const wide = goods('lamp', 'Qandil', 'lampa', [500, 400, 60], { placement: 'shift' }) // all over the room, from 2.1 m up
    const under = (height_cm: number) => {
      const ward = goods('ward', 'Kiyim shkafi', 'shkaf', [180, 60, height_cm])
      return designRoomState({ ...EMPTY, furniture: [{ id: 'mine', furniture_id: 'lamp', x: 0, y: 0, rotation: 0, onCeiling: true }] }, ROOM,
        { ...PLAN, furniture: [{ id: 'ward', name: 'Kiyim shkafi' }] }, ALL_PARTS, [ward, wide], 'mehmonxona', 2700).applied.furniture
    }
    expect([under(200), under(220)]).toEqual([1, 0])
  })

  it('on a wall, of a height the catalog does not have: as high as it was drawn, the ceiling pushes it down', () => {
    // Hung at 1.9 m and 1.2 m high, it is drawn from 1.5 m up under a ceiling of 2.7 m.
    const shelf = goods('shelf', 'Javon', 'dekor', [480, 40, 0], { height_cm: null, placement: 'devor' })
    const under = (height_cm: number, drawn?: Map<string, { h?: number }>, over: Partial<PlacedFurniture> = {}) => {
      const ward = goods('ward', 'Kiyim shkafi', 'shkaf', [180, 60, height_cm])
      const hung = ['0', '1', '2', '3'].map((wallId, i): PlacedFurniture => ({ id: `h${i}`, furniture_id: 'shelf', x: [0, 2300, 0, -2300][i], y: [-1800, 0, 1800, 0][i], rotation: [0, -1, 2, 1][i] * Math.PI / 2, wallId, elevationMm: 1900, ...over }))
      return designRoomState({ ...EMPTY, furniture: hung }, ROOM, { ...PLAN, furniture: [{ id: 'ward', name: 'Kiyim shkafi' }] }, ALL_PARTS, [ward, shelf], 'mehmonxona', 2700, {}, new Map(), drawn).applied.furniture
    }
    const all = (h: number) => new Map([0, 1, 2, 3].map((i) => [`h${i}`, { h }]))
    expect([under(140), under(170), under(195)]).toEqual([1, 1, 0])
    expect([under(140, all(1.2)), under(170, all(1.2))]).toEqual([1, 0])
    expect(under(170, all(0.5))).toBe(1)
  })

  // 44 of the shops' 74 ceiling pieces have no height in the catalog; the longest known is 120 cm.
  it.each<[string, number | null, CatalogFurniture[]]>([
    ['sold, its height not in the catalog', null, [{ ...goods('lamp', 'Qandil', 'lampa', [500, 400, 0], { placement: 'shift' }), height_cm: null }]],
    ['withdrawn', 7, []],
  ])('on the ceiling, %s: it is taken to hang 120 cm down', (_how, scaleOverride, sold) => {
    const under = (height_cm: number | null, ceilingMm: number | undefined) => {
      const ward = goods('ward', 'Kiyim shkafi', 'shkaf', [180, 60, 0], { height_cm })
      const lamp = { id: 'mine', furniture_id: 'lamp', name: 'Qandil', x: 0, y: 0, rotation: 0, onCeiling: true, ...(scaleOverride ? { scaleOverride } : {}) }
      return designRoomState({ ...EMPTY, furniture: [lamp] }, ROOM, { ...PLAN, furniture: [{ id: 'ward', name: 'Kiyim shkafi' }] }, ALL_PARTS, [ward, ...sold], 'mehmonxona', ceilingMm).applied.furniture
    }
    expect([145, 155, 230, null].map((h) => under(h, 2700))).toEqual([1, 0, 0, 0])
    expect([155, 175, 185].map((h) => under(h, 3000))).toEqual([1, 1, 0])
  })
})

describe("the user's own rug", () => {
  const big = { w: 4.4, d: 3.4, h: 0.02 }
  const named: Array<[string, string, string | undefined]> = [
    ['by its name', 'Mening gilamim', undefined], ['by its category alone', 'Object_12', 'gilam'],
  ]
  const chairs = [1, 2].map((i) => ({ ...SOFA, id: `k${i}`, name_uz: `Kreslo ${i}`, category: 'boshqa', footprint_w: 80, footprint_d: 80 }) as CatalogFurniture)

  it.each(named)('%s: the furniture and the floor lamp stand on it', (_how, name, category) => {
    const plan: AiDesignPlan = {
      ...PLAN, furniture: [SOFA, ...chairs].map((c) => ({ id: c.id, name: c.name_uz })), lights: [{ type: 'floor_lamp', zone: 'corner_0_1' }],
    }
    const on = (prev: PlacedFurniture[], own: OwnModels) => designRoomState({ ...EMPTY, furniture: prev }, ROOM, plan, ALL_PARTS, [SOFA, ...chairs], 'mehmonxona', 2700, {}, own)
    const bare = on([], new Map()), rug = on([row(0, 0, 0, { name })], new Map([['row', { ...big, category }]]))
    const where = (d: RoomDesign) => [d.furniture.filter((f) => f.id !== 'mine').map((f) => [f.furniture_id, f.x, f.y]), d.lights.map((l) => [l.xMm, l.zMm])]
    expect(bare.applied).toMatchObject({ furniture: 3, lights: 1 })
    expect(where(rug)).toEqual(where(bare))
  })

  it('a second rug is not put on it', () => {
    const rug = { ...SOFA, id: 'rug', name_uz: 'Gilam', category: 'gilam', footprint_w: 300, footprint_d: 200, height_cm: 2 } as CatalogFurniture
    const next = designRoomState({ ...EMPTY, furniture: [row(0, 0, 0, { name: 'Object_12' })] }, ROOM, { ...PLAN, furniture: [{ id: 'rug', name: 'Gilam' }] },
      ALL_PARTS, [rug], 'mehmonxona', 2700, {}, new Map([['row', { ...big, category: 'gilam' }]]))
    expect(next.applied.furniture).toBe(0)
  })
})

it("an own bed known by its category is the bedroom's bed", () => {
  const next = designRoomState({ ...EMPTY, furniture: [row(0, 0, 0, { name: 'Object_12' })] }, ROOM, { ...PLAN, furniture: [] },
    ALL_PARTS, [], 'yotoqxona', 2700, {}, new Map([['row', { w: 1.6, d: 2, h: 1, category: 'karavot' }]]))
  expect(next.applied.missingBed).toBeUndefined()
})

describe('the shelf is where the sizes come from', () => {
  const entry: UserFurnitureEntry = {
    id: 'row', name: 'Oshxona qatori', emoji: '📦', blobId: 'row', modelPath: '', scale: 1, sizeM: ROW, hasTextures: false,
  }
  beforeEach(() => {
    useRoomStore.getState().resetRoom()
    useRoomStore.setState({ userFurniture: [entry], geometry: ROOM, ceilingHeight: 2700 })
  })

  it('their kinds too: a rug in the open room is no furniture', () => {
    const big = { w: 4.4, d: 3.4, h: 0.02 }
    useRoomStore.setState({ userFurniture: [{ ...entry, name: 'Object_12', sizeM: big, category: 'gilam' }], furniture: [row(0, 0, 0, { name: 'Object_12' })] })
    expect(applyDesignPlan(PLAN, ALL_PARTS, [SOFA], 'mehmonxona').furniture).toBe(1)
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

describe('a piece made on /mebel, whatever it is called', () => {
  const entry = (over: Partial<UserFurnitureEntry>) => ({
    id: 'row', serverId: 'row', name: 'Yozuv stoli', emoji: '', blobId: 'b', modelPath: '', scale: 1, sizeM: ROW, category: 'shkaf', mebelPart: 'floor', version: 1, ...over,
  }) as UserFurnitureEntry
  const openRoom = (e: UserFurnitureEntry, own: PlacedFurniture) => {
    useRoomStore.getState().resetRoom()
    useRoomStore.setState({ geometry: ROOM, ceilingHeight: 2700, furniture: [{ ...own, name: e.name }], userFurniture: [e], catalogFurniture: [SOFA] })
    applyDesignPlan(PLAN, ALL_PARTS, [SOFA], 'mehmonxona')
    return useRoomStore.getState()
  }
  /** The row and the floor its doors open over. */
  const withFront = (own: PlacedFurniture) => [rectOf(own, ROW), storageFront(rectOf(own, ROW))]

  it.each(['Yozuv stoli', 'Divan', 'Moyka osti', 'Gilam javoni'])('«%s» stays where it stands, with free floor before it', (name) => {
    let placed = 0
    for (const own of ON_WALLS) {
      const { furniture } = openRoom(entry({ name }), own)
      expect(furniture[0]).toMatchObject({ id: 'mine', x: own.x, y: own.y, rotation: own.rotation })
      const sofa = sofaIn(furniture)
      if (!sofa) continue
      placed++
      const at = rectOf(sofa, { w: 2, d: 0.9 })
      expect([name, own.x, own.y, withFront(own).some((r) => overlaps(at, r, 0))]).toEqual([name, own.x, own.y, false])
    }
    expect(placed).toBeGreaterThan(6)
  })
  it('brings no water to the design, as an import called a sink does', () => {
    const points = (over: Partial<UserFurnitureEntry>) => openRoom(entry({ name: 'Moyka', ...over }), ON_WALLS[1]).plumbing.length
    expect([points({}), points({ mebelPart: undefined })]).toEqual([0, 3])
  })
  it('nor to the other rooms of the flat', async () => {
    const saved = { id: 'r2', name: 'Zal', room_type: 'mehmonxona', updated_at: 'u', geometry: ROOM, ceiling_height: 2700, surfaces: {}, state: { furniture: [{ ...ON_WALLS[1], name: 'Moyka' }], plumbing: [] } } as unknown as Room
    const written = async (over: Partial<UserFurnitureEntry>) => {
      useRoomStore.setState({ userFurniture: [entry({ name: 'Moyka', ...over })] })
      api.getRooms.mockResolvedValue([saved]); api.updateRoom.mockReset().mockResolvedValue({ updated_at: 'v' })
      await applyToOtherRooms({ aptId: 'a', currentRoomId: 'r1', source: { kind: 'plan', plan: PLAN } as never, parts: ALL_PARTS, catalog: [SOFA] })
      return (api.updateRoom.mock.calls[0][1].state.plumbing as unknown[]).length
    }
    expect([await written({}), await written({ mebelPart: undefined })]).toEqual([0, 3])
  })

  it('empty now, it is nowhere: the design of the room without it, and the piece kept in the room', async () => {
    const placed = (furniture: PlacedFurniture[]) => furniture.filter((f) => f.id !== 'mine').map(({ id: _id, ...f }) => f)
    const bare = placed(openRoom(entry({}), row(0, 0, 0, { id: 'mine', furniture_id: 'nobody', owned: true, existing: 'removed' } as never)).furniture)
    expect(bare).toHaveLength(1)
    let inItsWay = 0
    for (const own of ON_WALLS) {
      useRoomStore.getState().resetRoom()
      useRoomStore.setState({ geometry: ROOM, ceilingHeight: 2700, furniture: [own], userFurniture: [], emptyMade: ['row'], catalogFurniture: [SOFA] })
      applyDesignPlan(PLAN, ALL_PARTS, [SOFA], 'mehmonxona')
      const { furniture } = useRoomStore.getState()
      expect(placed(furniture)).toEqual(bare)
      expect(furniture[0]).toEqual(own)
      if (hitsSofa(furniture, own)) inItsWay++
    }
    expect(inItsWay).toBeGreaterThan(0)
  })
  it('nor in another room of the flat, which keeps it too', async () => {
    const written = async (own: PlacedFurniture, emptyMade: string[]) => {
      useRoomStore.setState({ userFurniture: emptyMade.length ? [] : [entry({})], emptyMade })
      const saved = { id: 'r2', name: 'Zal', room_type: 'mehmonxona', updated_at: 'u', ceiling_h: 2.7, geometry: { walls: ROOM.walls.map((w) => ({ id: w.id, length: w.length / 1000, elements: [] })), vertices: [[0, 0], [5, 0], [5, 4], [0, 4]] }, state: { furniture: [own] } } as unknown as Room
      api.getRooms.mockResolvedValue([saved]); api.updateRoom.mockReset().mockResolvedValue({ updated_at: 'v' })
      await applyToOtherRooms({ aptId: 'a', currentRoomId: 'r1', source: { kind: 'plan', plan: PLAN } as never, parts: ALL_PARTS, catalog: [SOFA] })
      return api.updateRoom.mock.calls[0][1].state.furniture as PlacedFurniture[]
    }
    const inItsWay = []
    for (const own of ON_WALLS) {
      const furniture = await written(own, ['row'])
      expect(furniture[0]).toEqual(own)
      if (hitsSofa(furniture, own)) inItsWay.push(own)
    }
    expect(inItsWay.length).toBeGreaterThan(0)
    expect(hitsSofa(await written(inItsWay[0], []), inItsWay[0])).toBe(false)
  })
})
