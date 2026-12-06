import { describe, it, expect } from 'vitest'
import type { RoomGeometry } from '@/store/types'
import type { PlacedBox } from '@/lib/placement'
import {
  HANG_CENTRE_MM, isHung, hangElevationMm, hungPose, nearestWallAlong, hungSolid,
  freeHangAlongMm, wallObstacleSolids, hungDragPose, floorSpotAtMm, hungDrawnPose, fitsInRoom,
} from './furnitureMount'

/** 2.5 m (A, C) by 2.0 m (B, D): wall A at z = -1.0 facing +z, x from -1.25 to 1.25. */
const geometry = { walls: [
  { id: 'A', length: 2500, elements: [] }, { id: 'B', length: 2000, elements: [] },
  { id: 'C', length: 2500, elements: [] }, { id: 'D', length: 2000, elements: [] },
] } as unknown as RoomGeometry
const MIRROR = { w: 0.6, d: 0.04, h: 0.8 }

describe('what is hung', () => {
  it('only a piece with both a wall and a height is hung: an old devor piece on the floor stays put (spec)', () => {
    expect(isHung({ wallId: 'A', elevationMm: 1100 })).toBe(true)
    expect(isHung({})).toBe(false)
    expect(isHung({ wallId: 'A' })).toBe(false)
    expect(isHung({ elevationMm: 0 })).toBe(false)
  })
})

describe('hangElevationMm: the bottom edge, from the height its middle is wanted at', () => {
  it('the middle at 150 cm: a 60 cm piece starts at 120 cm', () => {
    expect(HANG_CENTRE_MM).toBe(1500)
    expect(hangElevationMm(1500, 600, 2700)).toBe(1200)
  })
  it('above the ceiling: brought down under it', () => {
    expect(hangElevationMm(2600, 600, 2700)).toBe(2100)
  })
  it('below the floor: brought up onto it, and never negative when the piece is taller than the room', () => {
    expect(hangElevationMm(100, 600, 2700)).toBe(0)
    expect(hangElevationMm(1500, 3000, 2700)).toBe(0)
  })
})

describe('hungPose', () => {
  it('back on the wall, facing the room, centred where asked along it', () => {
    const p = hungPose(geometry, 'A', 1000, MIRROR)!
    expect(p.x).toBeCloseTo(-250, 0)
    expect(p.y).toBeCloseTo(-1000 + 20, 0)
    expect(p.rotation).toBeCloseTo(0)
  })
  it('kept on the wall at its ends', () => {
    expect(hungPose(geometry, 'A', 0, MIRROR)!.alongMm).toBe(300)
    expect(hungPose(geometry, 'A', 2500, MIRROR)!.alongMm).toBe(2200)
  })
  it('a wall shorter than the piece: its middle', () => {
    expect(hungPose(geometry, 'B', 100, { w: 3, d: 0.1 })!.alongMm).toBe(1000)
  })
  it('an unknown wall: null', () => {
    expect(hungPose(geometry, 'W9', 100, MIRROR)).toBeNull()
  })
})

describe('nearestWallAlong', () => {
  it('a point near wall A: wall A, measured along it', () => {
    const n = nearestWallAlong(geometry, { x: 0.25, z: -0.7 })!
    expect(n.wallId).toBe('A')
    expect(n.alongMm).toBeCloseTo(1500, 0)
    expect(n.distM).toBeCloseTo(0.3)
  })
})

describe('freeHangAlongMm: a hung piece keeps off what is on the wall, in 3D', () => {
  const obstacles = (electrical: { positionMm: number; heightMm: number }[]) =>
    wallObstacleSolids(geometry, 'A', { electrical: electrical.map((e, i) => ({ id: String(i), type: 'socket1', wallId: 'A', ...e })) })

  it('nothing there: where asked', () => {
    expect(freeHangAlongMm(geometry, 'A', 1000, MIRROR, 1100, [])).toBe(1000)
  })
  it('a switch where the mirror would hang: moved along the wall clear of it', () => {
    const along = freeHangAlongMm(geometry, 'A', 1000, MIRROR, 1100, obstacles([{ positionMm: 1000, heightMm: 1300 }]))!
    expect(Math.abs(along - 1000)).toBeGreaterThanOrEqual(300)
  })
  it('a socket low under it is no clash: the heights do not meet', () => {
    expect(freeHangAlongMm(geometry, 'A', 1000, MIRROR, 1100, obstacles([{ positionMm: 1000, heightMm: 300 }]))).toBe(1000)
  })
  it('a window: kept off it', () => {
    const g = { walls: geometry.walls.map((w) => w.id === 'A'
      ? { ...w, elements: [{ id: 'w', type: 'deraza', width: 1000, height: 1400, sill_height: 900, position: 500 }] } : w) } as unknown as RoomGeometry
    const along = freeHangAlongMm(g, 'A', 1000, MIRROR, 1100, wallObstacleSolids(g, 'A', {}))!
    expect(along <= 500 - 300 || along >= 1500 + 300).toBe(true)
  })
  it('a piece standing on the floor under it is no clash (a cabinet under a mirror)', () => {
    const cabinet = hungSolid(hungPose(geometry, 'A', 1000, { w: 0.8, d: 0.45 })!, { w: 0.8, d: 0.45, h: 0.85 }, 0)
    expect(freeHangAlongMm(geometry, 'A', 1000, MIRROR, 1100, [cabinet])).toBe(1000)
  })
  it('no free spot on the whole wall: null', () => {
    const wall = hungSolid(hungPose(geometry, 'A', 1250, { w: 2.5, d: 0.3 })!, { w: 2.5, d: 0.3, h: 2.7 }, 0)
    expect(freeHangAlongMm(geometry, 'A', 1000, MIRROR, 1100, [wall])).toBeNull()
  })
})

describe('hungDragPose: a hung piece follows the finger on its wall, and never leaves it', () => {
  it('the hit point on the wall plane gives the place along and the height of its middle', () => {
    const p = hungDragPose(geometry, 'A', { x: 0, y: 1.6, z: -1 }, MIRROR, 2700)!
    expect(p.x).toBeCloseTo(0, 0)
    expect(p.y).toBeCloseTo(-980, 0)
    expect(p.elevationMm).toBe(1200)
    expect(p.rotation).toBeCloseTo(0)
  })
})

describe('floorSpotAtMm: a floor tap places a piece', () => {
  it('a bed goes back-first onto the wall nearest the tap, where along it the tap was', () => {
    const s = floorSpotAtMm(geometry, [], { w: 1.6, d: 1.4 }, 'bed', { x: 0, z: 0.6 })!
    // Nearest wall to z = 0.6 is C (z = +1.0), facing -z: back on it, 4 cm off.
    expect(s.y).toBe(1000 - 700 - 40)
    expect(Math.abs(Math.cos(s.rotation) + 1)).toBeLessThan(1e-6)
    expect(s.x).toBeCloseTo(0, -1)
  })
  it('a chair lands right on the tap, squared to the nearest wall', () => {
    const s = floorSpotAtMm(geometry, [], { w: 0.5, d: 0.5 }, 'dining_chair', { x: 0.3, z: -0.2 })!
    expect(s.x).toBe(300)
    expect(s.y).toBe(-200)
  })
  it('a taken spot: moved to the nearest free one, not into the other piece', () => {
    const taken: PlacedBox[] = [{ x: 300, y: -200, rotation: 0, w: 0.6, d: 0.6 }]
    const s = floorSpotAtMm(geometry, taken, { w: 0.5, d: 0.5 }, 'dining_chair', { x: 0.3, z: -0.2 })!
    expect(Math.hypot(s.x - 300, s.y + 200)).toBeGreaterThan(500)
  })
  it('a hung piece above takes no floor', () => {
    const taken: PlacedBox[] = [{ x: 300, y: -200, rotation: 0, w: 0.6, d: 0.6, hung: true }]
    const s = floorSpotAtMm(geometry, taken, { w: 0.5, d: 0.5 }, 'dining_chair', { x: 0.3, z: -0.2 })!
    expect(s.x).toBe(300)
  })
  it('a kitchen set is left to the usual rule (its water wall and length): null', () => {
    expect(floorSpotAtMm(geometry, [], { w: 2, d: 0.6 }, 'kitchen_set', { x: 0, z: 0 })).toBeNull()
  })
})

describe('hungDrawnPose: a hung piece drawn bigger than its catalog says stays on its wall and under the ceiling (phone QA 2026-12-02)', () => {
  // «QA devor javoni»: uploaded as 0.8 x 0.21 x 0.9 m and hung at 1300 mm, but its GLB is drawn ceiling-high
  // (2.8 m) and 0.6 m deep: half of it went through the wall and through the ceiling.
  const stored = { ...hungPose(geometry, 'A', 1250, { w: 0.8, d: 0.21 })!, wallId: 'A', elevationMm: 1300 }
  it('its back on the wall by the depth it is drawn at, where along it it was put', () => {
    const p = hungDrawnPose(geometry, stored, { w: 0.8, d: 0.6, h: 0.9 }, 2700)!
    expect(p.x).toBe(0)
    expect(p.y).toBe(-1000 + 300)
  })
  it('its top under the ceiling: brought down by what it is drawn taller', () => {
    expect(hungDrawnPose(geometry, stored, { w: 0.8, d: 0.6, h: 2 }, 2700)!.elevationMm).toBe(700)
    expect(hungDrawnPose(geometry, stored, { w: 0.8, d: 0.6, h: 2.8 }, 2700)!.elevationMm).toBe(0)
  })
  it('drawn as its catalog says: exactly where it was saved', () => {
    expect(hungDrawnPose(geometry, stored, { w: 0.8, d: 0.21, h: 0.9 }, 2700)).toMatchObject({ x: stored.x, y: stored.y, elevationMm: 1300 })
  })
  it('kept inside its wall\'s ends by the width it is drawn at', () => {
    const atEnd = { ...hungPose(geometry, 'A', 300, { w: 0.6, d: 0.04 })!, wallId: 'A', elevationMm: 1300 }
    expect(hungDrawnPose(geometry, atEnd, { w: 1.2, d: 0.04, h: 0.6 }, 2700)!.x).toBe(-1250 + 600)
  })
  it('a wall the room no longer has: null (drawn where saved)', () => {
    expect(hungDrawnPose(geometry, { ...stored, wallId: 'W9' }, { w: 0.8, d: 0.6, h: 0.9 }, 2700)).toBeNull()
  })
})

describe('floorSpotAtMm: a bed is not put in front of a door (phone QA 2026-12, K7)', () => {
  // 3 m square, a 90 cm door in the middle of wall C: its swing leaves no 1.6 m run on C.
  const withDoor = { walls: [
    { id: 'A', length: 3000, elements: [] }, { id: 'B', length: 3000, elements: [] },
    { id: 'C', length: 3000, elements: [{ id: 'd1', type: 'eshik', width: 900, height: 2100, sill_height: 0, position: 1050 }] },
    { id: 'D', length: 3000, elements: [] },
  ] } as unknown as RoomGeometry
  it('the tapped wall has only the door\'s swing for it: another wall with room, not null (the old fallback ignored the door)', () => {
    const s = floorSpotAtMm(withDoor, [], { w: 1.6, d: 1.4 }, 'bed', { x: 0, z: 1.1 })
    expect(s).not.toBeNull()
    // Not on C (z = +1.5), where the swing is; on a wall with room for it, back on it, 4 cm off.
    const onA = s!.y === -1500 + 700 + 40
    const onSide = Math.abs(Math.abs(s!.x) - (1500 - 700 - 40)) < 1
    expect(onA || onSide).toBe(true)
  })
})

describe('fitsInRoom: whether a piece fits inside the room at all (phone QA 2026-12, K7)', () => {
  // 1.2 m by 3.0 m, the children's room of the QA.
  const narrow = { walls: [
    { id: 'A', length: 1200, elements: [] }, { id: 'B', length: 3000, elements: [] },
    { id: 'C', length: 1200, elements: [] }, { id: 'D', length: 3000, elements: [] },
  ] } as unknown as RoomGeometry
  it('a 2.03 x 2.45 m bed does not fit a 1.2 m wide room either way round: it is not put through the walls', () => {
    expect(fitsInRoom(narrow, { w: 2.03, d: 2.45 })).toBe(false)
  })
  it('a 0.9 x 2.0 m single bed does, turned along the room', () => {
    expect(fitsInRoom(narrow, { w: 0.9, d: 2.0 })).toBe(true)
    expect(fitsInRoom(narrow, { w: 2.0, d: 0.9 })).toBe(true)
  })
  it('the usual 2.5 x 2.0 room takes a 1.6 x 1.4 bed', () => {
    expect(fitsInRoom(geometry, { w: 1.6, d: 1.4 })).toBe(true)
  })
})

describe('a piece hung from the ceiling (a chandelier, placement = shift)', () => {
  it('isOnCeiling / isOffFloor: a ceiling piece takes no floor, as a hung one', async () => {
    const { isOnCeiling, isOffFloor } = await import('./furnitureMount')
    expect(isOnCeiling({ onCeiling: true })).toBe(true)
    expect(isOnCeiling({})).toBe(false)
    expect(isOffFloor({ onCeiling: true })).toBe(true)
    expect(isOffFloor({ wallId: 'A', elevationMm: 1200 })).toBe(true)
    expect(isOffFloor({})).toBe(false)
  })

  it('ceilingElevationMm: its top touches the ceiling; taller than the room, on the floor', async () => {
    const { ceilingElevationMm } = await import('./furnitureMount')
    expect(ceilingElevationMm(850, 2700)).toBe(1850)
    expect(ceilingElevationMm(3000, 2700)).toBe(0)
  })

  it('ceilingSpotAtMm: from a menu, the middle of the room, squared to a wall', async () => {
    const { ceilingSpotAtMm } = await import('./furnitureMount')
    const spot = ceilingSpotAtMm(geometry, [], { w: 0.68, d: 0.62 }, null)
    expect(Math.abs(spot.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(spot.y)).toBeLessThanOrEqual(1)
    expect(Math.round(Math.abs(spot.rotation) / (Math.PI / 2)) * (Math.PI / 2)).toBeCloseTo(Math.abs(spot.rotation))
  })

  it('ceilingSpotAtMm: right where it was tapped, kept inside the room', async () => {
    const { ceilingSpotAtMm } = await import('./furnitureMount')
    expect(ceilingSpotAtMm(geometry, [], { w: 0.4, d: 0.4 }, { x: 0.5, z: 0.3 })).toMatchObject({ x: 500, y: 300 })
    // Tapped at the wall: moved in until the whole lamp is under the ceiling.
    const atWall = ceilingSpotAtMm(geometry, [], { w: 0.4, d: 0.4 }, { x: 1.24, z: 0 })
    expect(atWall.x).toBeLessThanOrEqual(1250 - 200)
  })

  it('ceilingSpotAtMm: off another ceiling piece; a sofa below is not in its way', async () => {
    const { ceilingSpotAtMm } = await import('./furnitureMount')
    const lamp: PlacedBox = { x: 0, y: 0, rotation: 0, w: 0.6, d: 0.6, id: 'l1' }
    const spot = ceilingSpotAtMm(geometry, [lamp], { w: 0.6, d: 0.6 }, { x: 0, z: 0 })
    expect(Math.hypot(spot.x, spot.y)).toBeGreaterThanOrEqual(600)
  })
})
