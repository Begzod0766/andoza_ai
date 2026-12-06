/**
 * Phone QA 2026-12, K7: a 2.45 m bed picked in a 1.2 m children's room said "no room at the wall" and
 * was put anyway, through the walls. A piece that fits the room nowhere is not added; the user is told.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import type { RoomGeometry } from '@/store/types'

const toast = vi.hoisted(() => vi.fn())
vi.mock('@/components/ui/Toast', () => ({ showToast: toast }))

import { placeOnFloor, addFromCorner, hangFromCeiling, type MebelPick } from './placeAt'

const narrow = { walls: [
  { id: 'A', length: 1200, elements: [] }, { id: 'B', length: 3000, elements: [] },
  { id: 'C', length: 1200, elements: [] }, { id: 'D', length: 3000, elements: [] },
] } as unknown as RoomGeometry

const bed = (w: number, d: number): MebelPick => ({
  furnitureId: 'bed-1', name: 'Karavot 2', category: 'karavot', sizeM: { w, d }, placement: 'pol',
})

describe('a piece too big for the room is not put through its walls', () => {
  beforeEach(() => {
    toast.mockClear()
    useRoomStore.setState({ roomType: 'bolalar', name: 'Bolalar', geometry: narrow, furniture: [] })
  })

  it('a floor tap: nothing added, and a warning that it does not fit', () => {
    expect(placeOnFloor(bed(2.03, 2.45), { x: 0, z: 0 })).toBeNull()
    expect(useRoomStore.getState().furniture).toHaveLength(0)
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'error' }))
  })

  it('the menu add does the same', () => {
    expect(addFromCorner(bed(2.03, 2.45), null)).toBeNull()
    expect(useRoomStore.getState().furniture).toHaveLength(0)
  })

  it('a bed that fits is added as before', () => {
    expect(placeOnFloor(bed(0.9, 2.0), { x: 0, z: 0 })).not.toBeNull()
    expect(useRoomStore.getState().furniture).toHaveLength(1)
  })
})

describe('a bed with room only in the door\'s swing: added, and the user told (K7)', () => {
  const withDoor = { walls: [
    { id: 'A', length: 3000, elements: [] }, { id: 'B', length: 3000, elements: [] },
    { id: 'C', length: 3000, elements: [{ id: 'd1', type: 'eshik', width: 900, height: 2100, sill_height: 0, position: 1050 }] },
    { id: 'D', length: 3000, elements: [] },
  ] } as unknown as RoomGeometry
  beforeEach(() => {
    toast.mockClear()
    useRoomStore.setState({ roomType: 'yotoqxona', name: 'Yotoqxona', geometry: withDoor, furniture: [] })
  })
  it('a 2.03 x 2.45 m bed in a 3 x 3 m bedroom', () => {
    expect(placeOnFloor(bed(2.03, 2.45), { x: 0, z: 1.1 })).not.toBeNull()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'warning', title: expect.stringContaining('eshik') }))
  })
})

describe('a ceiling lamp (placement = shift) hangs from the ceiling, a bra on a wall', () => {
  const room = { walls: [
    { id: 'A', length: 4000, elements: [] }, { id: 'B', length: 3000, elements: [] },
    { id: 'C', length: 4000, elements: [] }, { id: 'D', length: 3000, elements: [] },
  ] } as unknown as RoomGeometry
  const chandelier: MebelPick = { furnitureId: 'cc0-chandelier', name: 'Qandil chiroq, klassik', category: 'lampa', sizeM: { w: 0.68, d: 0.62 }, heightM: 0.85, placement: 'shift' }
  const bra: MebelPick = { furnitureId: 'cc0-bra', name: 'Bra chiroq, loft', category: 'lampa', sizeM: { w: 0.15, d: 0.25 }, heightM: 0.34, placement: 'devor' }
  beforeEach(() => {
    toast.mockClear()
    useRoomStore.setState({ roomType: 'mehmonxona', name: 'Mehmonxona', geometry: room, furniture: [], ceilingHeight: 2700 })
  })

  it('from a menu (the corner menu, the Mebel panel): the middle of the room, marked onCeiling, no wall', () => {
    const id = addFromCorner(chandelier, null)
    const f = useRoomStore.getState().furniture.find((x) => x.id === id)!
    expect(f.onCeiling).toBe(true)
    expect(f.wallId).toBeUndefined()
    expect(Math.hypot(f.x, f.y)).toBeLessThan(100)
  })

  it('from the ring: over the tapped spot', () => {
    const id = hangFromCeiling(chandelier, { x: 1, z: -0.5 })
    expect(useRoomStore.getState().furniture.find((x) => x.id === id)).toMatchObject({ x: 1000, y: -500, onCeiling: true })
  })

  it('picked off the floor: still from the ceiling, over the tap', () => {
    const id = placeOnFloor(chandelier, { x: -1, z: 0.5 })
    expect(useRoomStore.getState().furniture.find((x) => x.id === id)).toMatchObject({ x: -1000, y: 500, onCeiling: true })
  })

  it('a second one keeps off the first', () => {
    addFromCorner(chandelier, null)
    addFromCorner(chandelier, null)
    const [a, b] = useRoomStore.getState().furniture
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(600)
  })

  it('a ceiling lamp does not take floor: a sofa put under it stands where it was tapped', () => {
    hangFromCeiling(chandelier, { x: 0, z: 0 })
    const id = placeOnFloor({ furnitureId: 'stol', name: 'Jurnal stoli', category: 'stol', sizeM: { w: 0.8, d: 0.5 }, placement: 'pol' }, { x: 0, z: 0 })
    expect(useRoomStore.getState().furniture.find((x) => x.id === id)).toMatchObject({ x: 0, y: 0 })
  })

  it('a bra is hung on the picked wall, as a wall piece', () => {
    const id = addFromCorner(bra, 'B')
    const f = useRoomStore.getState().furniture.find((x) => x.id === id)!
    expect(f.wallId).toBe('B')
    expect(f.elevationMm).toBeGreaterThan(1000)
    expect(f.onCeiling).toBeUndefined()
  })
})
