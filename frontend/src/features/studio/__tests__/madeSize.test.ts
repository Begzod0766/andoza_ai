/**
 * A piece made on /mebel is as big as it was made: no ceiling makes it smaller, no button and no saved size
 * changes it. A wall row is hung with its bottom 1400 mm up, as the /mebel page draws it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/components/ui/Toast', () => ({ showToast: vi.fn() }))

import { renderHook } from '@testing-library/react'
import { useShownBeside } from '@/hooks/useShownFurniture'
import { useRoomStore, type PlacedFurniture, type RoomGeometry, type UserFurnitureEntry } from '@/store/roomStore'
import { designRoomState } from '@/lib/aiDesign'
import { shelfModels } from '@/lib/ownModels'
import { promptSceneFromStore } from '@/lib/renderPrompt'
import { measuredFootprints, nudgeFurniture, stepFurnitureSize } from '../furnitureNudge'
import { addFromCorner, hangOnWall, uploadPick } from '../placeAt'
import { placedFurnitureBoxes } from '../nextFurnitureSpot'
import { plannerSession } from '../plannerSession'

const geometry = { walls: [4000, 3000, 4000, 3000].map((length, i) => ({ id: 'ABCD'[i], length, elements: [] })) } as unknown as RoomGeometry
const entry = (over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry => ({
  id: 'own', serverId: 'own', name: 'Shkaf', emoji: '', blobId: 'own', modelPath: 'blob:x', scale: 1, hasTextures: false,
  category: 'shkaf', placement: 'pol', sizeM: { w: 1.8, d: 0.56, h: 2.6 }, ...over,
})
const made = (over: Partial<UserFurnitureEntry> = {}) => entry({ mebelPart: 'floor', version: 1, ...over })
const ROW = made({ mebelPart: 'wall', placement: 'devor', sizeM: { w: 1.8, d: 0.32, h: 0.7 } })
const st = () => useRoomStore.getState()
const last = () => st().furniture[st().furniture.length - 1]
const box = () => placedFurnitureBoxes().find((b) => b.id === last().id)!
const shelf = (...userFurniture: UserFurnitureEntry[]) => useRoomStore.setState({ userFurniture })
const place = (over: Partial<PlacedFurniture> = {}) =>
  useRoomStore.setState({ furniture: [{ id: 'p', furniture_id: 'own', name: 'Shkaf', x: 0, y: -1200, rotation: 0, ...over }] })

beforeEach(() => {
  st().resetRoom()
  measuredFootprints.clear()
  useRoomStore.setState({
    geometry, ceilingHeight: 2400, furniture: [], userFurniture: [], emptyMade: [], catalogFurniture: [], washers: [], towelRails: [],
    plumbing: [], electricals: [], lights: [], roomType: 'mehmonxona', plumbingRiser: null,
  } as never)
})

describe('a made piece taller than the room', () => {
  /** Where it is put under this ceiling. */
  const under = (ceilingHeight: number, piece: UserFurnitureEntry) => {
    useRoomStore.setState({ ceilingHeight, furniture: [] })
    shelf(piece)
    addFromCorner(uploadPick(piece), null)
    return { x: last().x, y: last().y, rotation: last().rotation }
  }
  it.each([2.4, 2.6])('%s m under 2.4 m: put by its whole size, and measured so', (h) => {
    const sizeM = { w: 3.5, d: 0.8, h }
    expect(under(2400, entry({ sizeM }))).not.toEqual(under(6000, entry({ sizeM })))
    expect(under(2400, made({ sizeM }))).toEqual(under(6000, made({ sizeM })))
    expect(box()).toMatchObject(sizeM)
  })
  it('a design goes round the whole of it', () => {
    const sofa = { id: 'divan', name_uz: 'Divan', category: 'divan', footprint_w: 200, footprint_d: 90, height_cm: 80, placement: 'pol' }
    const plan = { furniture: [{ id: 'divan', name: 'Divan', qty: 1 }], surfaces: {} }
    const sofaUnder = (ceilingMm: number, piece: UserFurnitureEntry) => {
      shelf(piece)
      place({ y: 0 })
      const next = designRoomState(st(), geometry, plan as never, { furniture: true } as never, [sofa] as never, 'mehmonxona', ceilingMm, {}, shelfModels())
      return next.furniture.some((f) => f.furniture_id === 'divan')
    }
    // 1.6 m deep in the middle of a room 3 m deep: 70 cm are left on either side, for a sofa 90 cm deep.
    const sizeM = { w: 3.9, d: 1.6, h: 4.8 }
    expect([sofaUnder(6000, entry({ sizeM })), sofaUnder(2400, entry({ sizeM }))]).toEqual([false, true])
    expect([sofaUnder(6000, made({ sizeM })), sofaUnder(2400, made({ sizeM }))]).toEqual([false, false])
  })
})

describe('the size of a made piece', () => {
  it('no button changes it, and an import is resized as ever', () => {
    shelf(made())
    place()
    const before = st().furniture
    st().resizeFurniture('p', 1.5)
    stepFurnitureSize('p', 1)
    expect(st().furniture).toBe(before)
    shelf(entry())
    st().resizeFurniture('p', 1.5)
    expect(st().furniture[0].scaleOverride).toBe(1.5)
  })
  it('one saved on it is not read: on the floor, by the planner, in the prompt', () => {
    const read = () => {
      const [item] = plannerSession(st()).input.items
      return [box().w, box().h, item.rect.w, item.h, promptSceneFromStore(st() as never, {}).furniture[0].lengthCm]
    }
    place({ scaleOverride: 1.5, lengthCm: 90 })
    shelf(entry())
    expect(read()).toEqual([0.9, 2.6 * 1.5, 0.9, 2.6 * 1.5, 90])
    shelf(made())
    expect(read()).toEqual([1.8, 2.6, 1.8, 2.6, undefined])
  })
  it('a wall row whose saved copy is out of date takes no floor in a design', () => {
    shelf(ROW)
    place({ name: 'Eski nom', scaleOverride: 1.5, wallId: 'A', elevationMm: 1400, y: -1320 })
    const sofa = { id: 'divan', name_uz: 'Divan', category: 'divan', footprint_w: 380, footprint_d: 90, height_cm: 80, placement: 'pol' }
    const room = { ...geometry, walls: geometry.walls.map((w) => (w.id === 'C' ? { ...w, elements: [{ id: 'd', type: 'eshik', width: 900, height: 2100, position: 1500, sill_height: 0 }] } : w)) } as never
    const plan = { furniture: [{ id: 'divan', name: 'Divan', qty: 1 }], surfaces: {} }
    const next = designRoomState(st(), room, plan as never, { furniture: true } as never, [sofa] as never, 'mehmonxona', 2400, {}, shelfModels())
    expect(next.furniture.find((f) => f.furniture_id === 'divan')?.y).toBeLessThan(-900)
  })
  it('a lamp on one moves no further than the top goes now', () => {
    const lamp = entry({ id: 'lamp', sizeM: { w: 0.2, d: 0.2, h: 0.3 } })
    shelf(made({ sizeM: { w: 1, d: 0.56, h: 0.6 } }), lamp)
    place()
    useRoomStore.setState({ furniture: [...st().furniture, { id: 'l', furniture_id: 'lamp', x: 500, y: -1200, rotation: 0, elevationMm: 720, tabletop: { id: 'p', x: 0, y: 900, rotation: 0, dx: 500 } }] })
    expect(box()).toMatchObject({ x: 380, y0: 0.6 })
    expect(nudgeFurniture('l', 50, 0)).toBe(false)
    expect(nudgeFurniture('l', -80, 0)).toBe(true)
    expect(box()).toMatchObject({ x: 300, y0: 0.6 })
  })
})

describe('a made piece of a room beside this one', () => {
  it('is as it was made there too, and the list of a room without one is as it was', () => {
    shelf(made())
    const there = [{ id: 'p', furniture_id: 'own', name: 'Eski', x: 0, y: 0, rotation: 0, scaleOverride: 1.5 }]
    const other = [{ id: 's', furniture_id: 'divan', x: 0, y: 0, rotation: 0, scaleOverride: 1.5 }]
    expect(renderHook(() => useShownBeside(there)).result.current).toEqual([{ id: 'p', furniture_id: 'own', name: 'Shkaf', x: 0, y: 0, rotation: 0 }])
    expect(renderHook(() => useShownBeside(other)).result.current).toBe(other)
  })
})

describe('a made wall row, hung', () => {
  const hang = (piece: UserFurnitureEntry) => ({
    ring: (y: number) => hangOnWall(uploadPick(piece), 'A', { x: 0, y, z: -1.5 }),
    panel: () => addFromCorner(uploadPick(piece), null),
  })
  it('its bottom is 1400 mm up, from the panel and wherever the wall was tapped', () => {
    shelf(ROW)
    hang(ROW).panel()
    expect(last().elevationMm).toBe(1400)
    for (const y of [0.4, 1.3, 2.3]) {
      useRoomStore.setState({ furniture: [] })
      hang(ROW).ring(y)
      expect(last()).toMatchObject({ wallId: 'A', elevationMm: 1400, x: 0 })
    }
  })
  it('under a low ceiling its top is at the ceiling', () => {
    useRoomStore.setState({ ceilingHeight: 2000 })
    shelf(ROW)
    hang(ROW).panel()
    expect(last().elevationMm).toBe(1300)
  })
  it('moved afterwards, it stays where it was let go', () => {
    shelf(ROW)
    hang(ROW).panel()
    st().moveFurniture(last().id, last().x, last().y, last().rotation, { wallId: last().wallId!, elevationMm: 900 })
    expect(box().y0).toBe(0.9)
  })
  it('an upload hangs with its middle where the wall was tapped', () => {
    const shelfed = entry({ placement: 'devor', sizeM: { w: 1.8, d: 0.32, h: 0.7 } })
    shelf(shelfed)
    hang(shelfed).ring(1.3)
    expect(last().elevationMm).toBe(950)
  })
})
