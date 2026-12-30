import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import type { RoomGeometry } from '@/store/types'
import { wallLightSpot } from "@/lib/wallLightSpot"
import { lightType } from "@/lib/lightCatalog"
import { addFromCorner, hangOnWall, placeOnFloor, type MebelPick } from '../placeAt'

vi.mock('@/components/ui/Toast', () => ({ showToast: vi.fn() }))

/** 2.5 m (A, C) by 2.0 m (B, D); wall A at z = -1.0 facing +z. Ceiling 2.7 m. */
const geometry = { walls: [
  { id: 'A', length: 2500, elements: [] }, { id: 'B', length: 2000, elements: [] },
  { id: 'C', length: 2500, elements: [] }, { id: 'D', length: 2000, elements: [] },
] } as unknown as RoomGeometry
const st = () => useRoomStore.getState()
const MIRROR: MebelPick = { furnitureId: 'oyna', name: 'Oyna 1', category: 'boshqa', sizeM: { w: 0.6, d: 0.04 }, heightM: 0.6, placement: 'devor' }
const BED: MebelPick = { furnitureId: 'bed', name: 'Karavot 1', category: 'karavot', sizeM: { w: 1.6, d: 1.4 }, heightM: 1, placement: 'pol' }
const last = () => st().furniture[st().furniture.length - 1]

beforeEach(() => {
  st().resetRoom()
  useRoomStore.setState({ geometry, ceilingHeight: 2700, furniture: [], catalogFurniture: [], electricals: [], towelRails: [] })
})

describe('the wall ring: a wall piece hangs where the wall was tapped', () => {
  it('on that wall, its middle at the height tapped, back on the wall', () => {
    hangOnWall(MIRROR, 'A', { x: 0, y: 1.7, z: -1 })
    expect(last()).toMatchObject({ furniture_id: 'oyna', wallId: 'A', elevationMm: 1400, x: 0, y: -980 })
    expect(last().rotation).toBeCloseTo(0)
  })
  it('a tap near the ceiling: brought down under it', () => {
    hangOnWall(MIRROR, 'A', { x: 0, y: 2.65, z: -1 })
    expect(last().elevationMm).toBe(2100)
  })
  it('a switch where it was tapped: moved along the wall clear of it', () => {
    useRoomStore.setState({ electricals: [{ id: 'e', type: 'switch1', wallId: 'A', positionMm: 1250, heightMm: 1350 }] })
    hangOnWall(MIRROR, 'A', { x: 0, y: 1.7, z: -1 })
    expect(Math.abs(last().x)).toBeGreaterThanOrEqual(300)
  })
  it('a second piece where the first hangs: kept off it', () => {
    hangOnWall(MIRROR, 'A', { x: 0, y: 1.7, z: -1 })
    hangOnWall(MIRROR, 'A', { x: 0, y: 1.7, z: -1 })
    const [a, b] = st().furniture
    expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(600)
  })
})

describe('the corner menu: a wall piece is hung, the rest as before', () => {
  it('keeps a shop sconce and a standard wall light off the middle door and its trim', () => {
    const door = { id: 'd', type: 'eshik' as const, width: 960, height: 2150, position: 770, sill_height: 0 }
    const room = { ...geometry, walls: geometry.walls.map(w => w.id === 'A' ? { ...w, elements: [door] } : w) }
    useRoomStore.setState({ geometry: room })
    addFromCorner({ ...MIRROR, name: 'devor bra', sizeM: { w: 0.2, d: 0.1 } }, null)
    expect(Math.abs(last().x)).toBeGreaterThanOrEqual(630)
    const bra = wallLightSpot(room, [], { id: 'l', type: 'bra', xMm: 1250, zMm: 1000 }, lightType('bra'), 2700)
    expect(Math.abs(bra!.xMm - 1250)).toBeGreaterThanOrEqual(610)
    expect(addFromCorner({ ...MIRROR, sizeM: { w: 2.5, d: 0.1 } }, 'A')).toBeNull()
    expect(st().furniture).toHaveLength(1)
  })

  it('on the picked wall, its middle 150 cm up', () => {
    addFromCorner(MIRROR, 'B')
    expect(last()).toMatchObject({ wallId: 'B', elevationMm: 1200 })
  })
  it('no wall picked: the first wall with room', () => {
    addFromCorner(MIRROR, null)
    expect(last()).toMatchObject({ wallId: 'A', elevationMm: 1200 })
  })
  it("'ALL' is no wall: the first wall with room", () => {
    addFromCorner(MIRROR, 'ALL')
    expect(last().wallId).toBe('A')
  })
  it('a floor piece stands on the floor, not hung', () => {
    addFromCorner(BED, 'A')
    expect(last().wallId).toBeUndefined()
    expect(last().elevationMm).toBeUndefined()
  })
})

describe('the floor ring', () => {
  it('a bed goes onto the wall nearest the tap', () => {
    placeOnFloor(BED, { x: 0, z: 0.6 })
    expect(last()).toMatchObject({ furniture_id: 'bed', y: 260 })
    expect(last().wallId).toBeUndefined()
  })
})
