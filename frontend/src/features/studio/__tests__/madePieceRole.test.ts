/**
 * A piece made on /mebel is what its size says, never what it is called: «Moyka osti» is no sink and
 * «Oshxona garnituri» no kitchen set cut to its wall. A floor row with base cabinets holds the kitchen sink.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/components/ui/Toast', () => ({ showToast: vi.fn() }))

import { useRoomStore, type PlacedFurniture, type RoomGeometry, type UserFurnitureEntry } from '@/store/roomStore'
import { addFromCorner, placeOnFloor, uploadPick } from '../placeAt'
import { placedFurnitureBoxes } from '../nextFurnitureSpot'
import { plannerSession } from '../plannerSession'
import { furnitureObstacles } from '../furnitureObstacles'
import { roomFitWarnings, roomFixtureOverlaps, roomClearances } from '../fixtureClearance'
import { tablesFor } from '@/lib/tabletop'
import { kitchenSetWall } from '@/lib/backsplash'
import { shownWashers } from '@/pages/studio/three-d/Washers3D'

const wall = (id: string, length: number, elements: unknown[] = []) => ({ id, length, elements })
/** 4 by 3 m; wall A at z = -1.5 facing +z. */
const ROOM = { walls: [wall('A', 4000), wall('B', 3000), wall('C', 4000), wall('D', 3000)] } as unknown as RoomGeometry
/** A window nearly as wide as its wall. */
const window = (id: string) => ({ id, type: 'deraza', width: 3000, height: 1400, position: 500, sill_height: 900 })

const made = (over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry => ({
  id: 'made', serverId: 'made', name: 'Moyka osti', emoji: '', blobId: 'made:v1', modelPath: 'blob:x', scale: 1,
  category: 'shkaf', placement: 'pol', sizeM: { w: 1.8, d: 0.56, h: 0.72 }, mebelPart: 'floor', mebelProjectId: 'p', version: 1, hasBase: false, ...over,
})
const TALL = { sizeM: { w: 1.2, d: 0.6, h: 2.1 } }
const NAMES = ['Moyka osti', 'Oshxona garnituri', 'Gilam javoni', 'Dush', 'Osma unitaz', 'Televizor tumbasi', 'Divan']
const st = () => useRoomStore.getState()
const last = () => st().furniture[st().furniture.length - 1]
const box = () => placedFurnitureBoxes().find((b) => b.id === last().id)!

function room(piece: UserFurnitureEntry, over: Record<string, unknown> = {}) {
  useRoomStore.setState({ userFurniture: [piece], ...over })
}
beforeEach(() => {
  st().resetRoom()
  useRoomStore.setState({
    geometry: ROOM, ceilingHeight: 2700, furniture: [], userFurniture: [], emptyMade: [], catalogFurniture: [], washers: [], towelRails: [],
    plumbing: [], electricals: [], lights: [], roomType: 'oshxona', plumbingRiser: null,
  } as never)
})

describe('a made piece in the open room', () => {
  it.each(NAMES)('«%s», low: a desk by its height, named as on the shelf', (name) => {
    room(made({ name }))
    addFromCorner(uploadPick(st().userFurniture[0]), null)
    expect(box()).toMatchObject({ role: 'desk', name, kitchenRow: false, made: true })
  })
  it.each(NAMES)('«%s», tall: a wardrobe by its height', (name) => {
    room(made({ name, ...TALL }))
    addFromCorner(uploadPick(st().userFurniture[0]), null)
    expect(box()).toMatchObject({ role: 'wardrobe', name, kitchenRow: false })
  })

  it.each(NAMES)('«%s» brings no water and no drain, added, moved or the room redrawn', (name) => {
    room(made({ name }))
    addFromCorner(uploadPick(st().userFurniture[0]), null)
    expect(st().plumbing).toEqual([])
    st().moveFurniture(last().id, 100, 100, 0)
    st().setWallLength('A', 4200)
    st().seedFixturePoints()
    expect(st().plumbing).toEqual([])
  })

  it.each(['Moyka osti', 'Oshxona garnituri'])('«%s» is not cut to the wall', (name) => {
    room(made({ name, sizeM: { w: 2.4, d: 0.56, h: 0.72 } }), { geometry: { walls: [wall('A', 2000), wall('B', 2600), wall('C', 2000), wall('D', 2600)] } })
    addFromCorner(uploadPick(st().userFurniture[0]), null)
    expect(last().lengthCm).toBeUndefined()
    expect(box().w).toBeCloseTo(2.4)
  })

  it.each(['Moyka osti', 'Oshxona garnituri'])('«%s» goes where the floor is tapped', (name) => {
    room(made({ name }))
    expect(placeOnFloor(uploadPick(st().userFurniture[0]), { x: 0, z: -1.2 })).not.toBeNull()
    expect(last().lengthCm).toBeUndefined()
    expect(last().y).toBeCloseTo(-1500 + 280 + 20, -2) // its back on wall A, the one tapped
  })

  it('a low one may stand under the window, a tall one not', () => {
    const geometry = { walls: [wall('A', 4000, [window('w')]), wall('B', 3000), wall('C', 4000, [window('v')]), wall('D', 3000)] }
    const underOne = (over: Partial<UserFurnitureEntry>) => {
      room(made(over), { geometry, furniture: [] })
      addFromCorner(uploadPick(st().userFurniture[0]), null)
      return Math.abs(last().x) < 700 && Math.abs(last().y) > 900
    }
    expect(underOne({ name: 'Oshxona garnituri' })).toBe(true)
    expect(roomFitWarnings(st())).toEqual([])
    expect(underOne({ name: 'Moyka osti', ...TALL })).toBe(false)
    expect([underOne({ name: 'Shkaf' }), underOne({ name: 'Yozuv stoli', ...TALL })]).toEqual([true, false])
    useRoomStore.setState({ furniture: [{ ...last(), x: 0, y: -1180, rotation: 0 }] })
    expect(roomFitWarnings(st()).map((w) => w.kind)).toEqual(['window'])
  })

  it('a table lamp may stand on a low one, never on a tall one', () => {
    const lamp = { id: 'lamp', name: 'Stol lampasi', emoji: '', blobId: 'l', modelPath: '', scale: 1, sizeM: { w: 0.2, d: 0.2, h: 0.4 } } as UserFurnitureEntry
    const tables = (over: Partial<UserFurnitureEntry>) => {
      useRoomStore.setState({ userFurniture: [made(over), lamp], furniture: [
        { id: 'm', furniture_id: 'made', name: 'x', x: 0, y: -1200, rotation: 0 }, { id: 'l', furniture_id: 'lamp', name: 'x', x: 900, y: 0, rotation: 0 },
      ] })
      return tablesFor('l', placedFurnitureBoxes(), st().furniture, 2700).map((b) => b.id)
    }
    for (const name of NAMES) {
      expect(tables({ name })).toEqual(['m'])
      expect(tables({ name, ...TALL })).toEqual([])
    }
  })

  it('is no rug to the piece dragged past it', () => {
    const own = [made({ name: 'Gilam javoni' })]
    const pieces = [{ id: 'm', furniture_id: 'made', name: 'Gilam javoni', x: 0, y: 0, rotation: 0 }, { id: 's', furniture_id: 'divan', name: 'Divan', x: 900, y: 0, rotation: 0 }]
    expect(furnitureObstacles(pieces, 's', [], own).map((f) => f.id)).toEqual(['m'])
    expect(furnitureObstacles(pieces, 's', [])).toEqual([]) // an own import called so is one still
  })

  it('gets no warning a plumbing fixture gets', () => {
    for (const name of NAMES) {
      room(made({ name }), { furniture: [
        { id: 'm', furniture_id: 'made', name, x: 0, y: -1200, rotation: 0 }, { id: 'n', furniture_id: 'made', name, x: 300, y: -1000, rotation: 0 },
      ] })
      expect([name, roomClearances(st()), roomFixtureOverlaps(st())]).toEqual([name, [], []])
    }
  })
})

describe('the planner', () => {
  const at = (x: number, y: number, rotation = 0): PlacedFurniture => ({ id: 'm', furniture_id: 'made', name: 'Yozuv stoli', x, y, rotation })
  it.each(['Moyka osti', 'Oshxona garnituri', 'Yozuv stoli', 'Divan'])('«%s», low or tall, is a shelf to it: movable, no anchor of a work corner', (name) => {
    for (const over of [{}, TALL]) {
      room(made({ name, ...over }), { furniture: [at(0, -1200)] })
      expect(plannerSession(st()).input.items).toMatchObject([{ id: 'piece-m', role: 'shelf', name, locked: false }])
    }
  })
  it('a row that holds the sink stays with it, and the sink is no machine of its own', () => {
    const items = (hasBase: boolean) => {
      room(made({ hasBase }), { furniture: [at(0, -1200)], washers: [{ id: 's', kind: 'kitchen_sink', wallId: 'A', positionMm: 2000 }] })
      return plannerSession(st()).input.items.map((i) => [i.role, i.locked])
    }
    expect(items(true)).toEqual([['shelf', true]])
    expect(items(false)).toEqual([['shelf', false], ['machine', true]])
  })
})

describe('the kitchen sink and the backsplash', () => {
  const rows = () => placedFurnitureBoxes().filter((p) => p.kitchenRow).map((p) => ({ x: p.x / 1000, z: p.y / 1000, w: p.w, d: p.d, rotation: p.rotation }))
  /** The row along all of wall A, the sink then added. */
  function sinkBy(over: Partial<UserFurnitureEntry>) {
    room(made({ sizeM: { w: 3.9, d: 0.56, h: 0.72 }, ...over }), { furniture: [{ id: 'm', furniture_id: 'made', name: 'x', x: 0, y: -1200, rotation: 0 }], washers: [] })
    st().addKitchenSink()
    const sink = st().washers[0]
    return { onRow: sink.wallId === 'A', drawn: shownWashers(st().washers, st().geometry, rows()).length, wall: kitchenSetWall(st().geometry, rows()) }
  }
  it.each(['Moyka osti', 'Oshxona garnituri', 'Shkaf'])('«%s» with base cabinets holds the sink and has the backsplash on its wall', (name) => {
    expect(sinkBy({ name, hasBase: true })).toEqual({ onRow: true, drawn: 0, wall: 'A' })
  })
  it.each(['Moyka osti', 'Oshxona garnituri', 'Shkaf'])('«%s» with none does neither', (name) => {
    expect(sinkBy({ name, hasBase: false })).toEqual({ onRow: false, drawn: 1, wall: null })
  })
  it('nor does a wall row, whatever its project has below', () => {
    room(made({ mebelPart: 'wall', placement: 'devor', hasBase: true }), { furniture: [{ id: 'm', furniture_id: 'made', name: 'x', x: 0, y: -1340, rotation: 0, wallId: 'A', elevationMm: 1400 }] })
    expect(rows()).toEqual([])
  })
  it('the sink dragged along the wall goes into the row', () => {
    const into = (hasBase: boolean) => {
      room(made({ sizeM: { w: 3.9, d: 0.56, h: 0.72 }, hasBase }), { furniture: [{ id: 'm', furniture_id: 'made', name: 'x', x: 0, y: -1200, rotation: 0 }], washers: [] })
      return st().addWasherAt('A', 2000, { kind: 'kitchen_sink' })
    }
    expect([into(true), into(false)]).toEqual([true, false])
  })
})
