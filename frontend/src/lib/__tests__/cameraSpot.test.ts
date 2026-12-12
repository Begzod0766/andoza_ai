import { describe, expect, it } from 'vitest'
import {
  CAMERA_PIECE_CLEARANCE_MM, CAMERA_WALL_CLEARANCE_MM, cameraFootprints, cameraSpotPlan, distanceToFootprint,
  edgeClearance, roomCentrePlan, type FloorFootprint,
} from '@/lib/roomCentre'
import type { RoomBounds } from '@/lib/furnitureBounds'

/** A room in plan mm, as `roomBoundsFromGeometry` builds it for an outline. */
function room(outline: [number, number][]): RoomBounds {
  const xs = outline.map(([x]) => x)
  const zs = outline.map(([, z]) => z)
  return { W: Math.max(...xs) - Math.min(...xs), D: Math.max(...zs) - Math.min(...zs), inner: null, outline }
}

const RECT = room([[0, 0], [5000, 0], [5000, 4000], [0, 4000]])
const L = room([[0, 0], [6000, 0], [6000, 2000], [2000, 2000], [2000, 6000], [0, 6000]])

const clearOfAll = (p: { x: number; z: number }, fs: FloorFootprint[]) =>
  fs.every((f) => distanceToFootprint(p.x, p.z, f) >= CAMERA_PIECE_CLEARANCE_MM - 1e-6)

describe('cameraSpotPlan', () => {
  it('an empty room keeps the middle of the floor', () => {
    expect(cameraSpotPlan(RECT, [])).toEqual(roomCentrePlan(RECT))
    expect(cameraSpotPlan(L, [])).toEqual(roomCentrePlan(L))
  })

  it('a piece well away from the middle leaves the camera there', () => {
    const sofa: FloorFootprint = { x: 2500, z: 400, w: 2000, d: 800, rotation: 0 }
    expect(cameraSpotPlan(RECT, [sofa])).toEqual(roomCentrePlan(RECT))
  })

  it('a sofa on the middle: the camera moves to the nearest free floor', () => {
    const sofa: FloorFootprint = { x: 2500, z: 2000, w: 2200, d: 900, rotation: 0 }
    const spot = cameraSpotPlan(RECT, [sofa])
    expect(spot).not.toEqual(roomCentrePlan(RECT))
    expect(clearOfAll(spot, [sofa])).toBe(true)
    expect(edgeClearance(spot.x, spot.z, RECT.outline!)).toBeGreaterThanOrEqual(CAMERA_WALL_CLEARANCE_MM - 1e-6)
    // Nearest: past the sofa's long side, not round its end — 450 + 400 mm from the middle.
    expect(Math.hypot(spot.x - 2500, spot.z - 2000)).toBeLessThan(900)
  })

  it('a piece within 0.4 m of the middle also moves it', () => {
    const table: FloorFootprint = { x: 2500, z: 2000 + 300 + 250, w: 1200, d: 500, rotation: 0 }
    expect(distanceToFootprint(2500, 2000, table)).toBeLessThan(CAMERA_PIECE_CLEARANCE_MM)
    const spot = cameraSpotPlan(RECT, [table])
    expect(clearOfAll(spot, [table])).toBe(true)
  })

  it('an L-shaped room with its middle taken stays on the floor, clear of the walls', () => {
    const pole = roomCentrePlan(L)
    const island: FloorFootprint = { x: pole.x, z: pole.z, w: 1400, d: 1400, rotation: Math.PI / 4 }
    const spot = cameraSpotPlan(L, [island])
    expect(clearOfAll(spot, [island])).toBe(true)
    expect(edgeClearance(spot.x, spot.z, L.outline!)).toBeGreaterThanOrEqual(CAMERA_WALL_CLEARANCE_MM - 1e-6)
  })

  it('a room packed with furniture keeps the middle', () => {
    const packed: FloorFootprint[] = []
    for (let x = 500; x < 5000; x += 1000) for (let z = 500; z < 4000; z += 1000) packed.push({ x, z, w: 900, d: 900, rotation: 0 })
    expect(cameraSpotPlan(RECT, packed)).toEqual(roomCentrePlan(RECT))
  })
})

describe('cameraFootprints', () => {
  const W = 5000
  const D = 4000
  it('leaves out rugs, low pieces and pieces hung above the eye; turns world mm into plan mm', () => {
    const fs = cameraFootprints([
      { x: 0, y: 0, w: 2, d: 3, rotation: 0, h: 0.01, role: 'rug' },
      { x: 0, y: 0, w: 1, d: 1, rotation: 0, h: 0.2 },
      { x: 0, y: 0, w: 1, d: 0.4, rotation: 0, h: 0.7, hung: true, y0: 1.8 },
      { x: 100, y: -200, w: 2, d: 0.9, rotation: 0, h: 0.8, role: 'sofa' },
    ], { W, D })
    expect(fs).toEqual([{ x: 2600, z: 1800, w: 2000, d: 900, rotation: 0 }])
  })
})
