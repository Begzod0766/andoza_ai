import { describe, it, expect } from 'vitest'
import type { RoomGeometry } from '@/store/types'
import type { PlacedBox } from '@/lib/placement'
import {
  HANG_CENTRE_MM, isHung, hangElevationMm, hungPose, nearestWallAlong, hungSolid,
  freeHangAlongMm, wallObstacleSolids, hungDragPose, floorSpotAtMm,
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
