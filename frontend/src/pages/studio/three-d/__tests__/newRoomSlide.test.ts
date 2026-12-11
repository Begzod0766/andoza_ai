/**
 * A new room wider than the wall it goes through, in a flat (2026-12-12): centred on the wall it
 * reached round the corner into the next room, and was refused — «Bu devor orqasida allaqachon xona
 * bor: "Xona"» for a wall with nothing behind it. It is slid along the wall instead, clear of the
 * neighbour, still sharing enough of the wall for a door.
 */
import { describe, it, expect } from 'vitest'
import { slideClearOfRooms } from '../useAddRoomNavigation'
import { roomsOverlap, type LayoutRect } from '@/lib/newRoomFromWall'
import { connectingDoorFor, CONNECTING_DOOR_MM, DOOR_EDGE_MM } from '@/lib/sharedOpenings'
import { apiPositionToStoreMm } from '@/lib/wallPositions'
import type { RoomGeometry } from '@/store/roomStore'

const MIN_SHARED = (CONNECTING_DOOR_MM.width + 2 * DOOR_EDGE_MM) / 1000

// The screenshot's flat, roughly: a small room (2.5 × 2.5 m) at the origin, and a room in front
// of it (south, +z) that reaches further west than it. The new room goes WEST, through the small
// room's left wall: 3.5 wide (x) × 3 deep (z), one 0.2 m wall away.
const small = { x: 0, z: 0, widthM: 2.5, depthM: 2.5 }
const front: LayoutRect = { x: -1, z: 2.5 / 2 + 0.2 + 1.5, widthM: 6, depthM: 3 }
const westOf = (shiftM: number): LayoutRect => ({
  x: -small.widthM / 2 - 0.2 - 3.5 / 2, z: 0 + shiftM, widthM: 3.5, depthM: 3,
})

describe('slideClearOfRooms', () => {
  it('centred, the new room runs into the room in front: the case that was refused', () => {
    expect(roomsOverlap(westOf(0), front)).toBe(true)
  })

  it('slides it back along the wall, away from that room, by as little as clears it', () => {
    const shift = slideClearOfRooms(westOf, [front], false, small.depthM / 2, MIN_SHARED)
    expect(shift).not.toBeNull()
    expect(shift!).toBeLessThan(0) // north, away from the room to the south
    expect(roomsOverlap(westOf(shift!), front)).toBe(false)
    // Just enough: the new room's south edge meets the other room's north edge.
    expect(westOf(shift!).z + 1.5).toBeCloseTo(front.z - 1.5, 2)
    // Still behind the tapped wall, with room for a door on the stretch they share.
    const shared = Math.min(small.depthM / 2, shift! + 1.5) - Math.max(-small.depthM / 2, shift! - 1.5)
    expect(shared).toBeGreaterThanOrEqual(MIN_SHARED)
  })

  it('leaves a room that fits where it is', () => {
    expect(slideClearOfRooms(westOf, [], false, small.depthM / 2, MIN_SHARED)).toBe(0)
  })

  it('refuses when only a slide off the wall would clear it', () => {
    // A room right behind the wall itself: no slide keeps a door's worth of shared wall.
    const behind: LayoutRect = { x: westOf(0).x, z: 0, widthM: 3.5, depthM: 6 }
    expect(slideClearOfRooms(westOf, [behind], false, small.depthM / 2, MIN_SHARED)).toBeNull()
  })
})

describe('connectingDoorFor, slid', () => {
  const geometry = {
    walls: [
      { id: 'A', length: 2500, elements: [] },
      { id: 'B', length: 2500, elements: [] },
      { id: 'C', length: 2500, elements: [] },
      { id: 'D', length: 2500, elements: [] },
    ],
  } as unknown as RoomGeometry

  it('puts the door in the middle of the wall the two rooms share, not of the new room\'s wall', () => {
    // West through D; the new room (3 m deep along z) slid 0.6 m north (−z).
    const got = connectingDoorFor(geometry, 'D', { widthMm: 3500, depthMm: 3000 }, -600)!
    expect(got.wallId).toBe('B')
    const [el] = got.elements
    const leftMm = apiPositionToStoreMm(el.position, 3000, el.width * 1000)
    const centreOnNewWall = leftMm + 450
    // Shared stretch, from the tapped wall's midpoint: [-1.25, 1.25] ∩ [-2.1, 0.9] = [-1.25, 0.9];
    // its middle -0.175 m is 1.5 - 0.6 - 0.175... measured on the new wall from its start:
    // 1500 + (-175) - (-600) = 1925 mm.
    expect(centreOnNewWall).toBeCloseTo(1925, 0)
  })

  it('gives no door when the shared stretch is too short for one', () => {
    expect(connectingDoorFor(geometry, 'D', { widthMm: 3500, depthMm: 3000 }, -2500)).toBeNull()
  })

  it('unslid, it is the centred door it always was', () => {
    const got = connectingDoorFor(geometry, 'D', { widthMm: 3500, depthMm: 3000 })!
    expect(got.elements[0].position).toBeCloseTo(0.5)
  })
})
