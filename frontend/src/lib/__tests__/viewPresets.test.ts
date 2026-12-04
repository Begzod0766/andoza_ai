/**
 * The camera list's ready views (tester item 6, spec 2026-12-04 6A): «Old / chap / o'ng devor»
 * are named from the room's opening view, and «Yuqoridan» looks down on the whole room.
 */
import { describe, it, expect } from 'vitest'
import { pickSideWalls, topViewFraming, type SideWall } from '../viewPresets'

// A 4 × 3 m room centred on the origin; the inward normals point into the room.
const box: SideWall[] = [
  { id: 'n', midX: 0, midZ: -1.5, length: 4, dirX: 1, dirZ: 0, normal: { x: 0, z: 1 } },
  { id: 'e', midX: 2, midZ: 0, length: 3, dirX: 0, dirZ: 1, normal: { x: -1, z: 0 } },
  { id: 's', midX: 0, midZ: 1.5, length: 4, dirX: -1, dirZ: 0, normal: { x: 0, z: -1 } },
  { id: 'w', midX: -2, midZ: 0, length: 3, dirX: 0, dirZ: -1, normal: { x: 1, z: 0 } },
]
// The opening view: from the +z side, looking toward −z.
const opening = { position: [0, 5, 8] as [number, number, number], target: [0, 1, 0] as [number, number, number] }

describe('pickSideWalls', () => {
  it('the front wall is the one the opening view faces; left and right are as the viewer sees them', () => {
    expect(pickSideWalls(box, opening)).toEqual({ front: 'n', left: 'w', right: 'e' })
  })

  it('turns with the opening view: seen from +x, the front is the west wall', () => {
    const fromEast = { position: [8, 5, 0] as [number, number, number], target: [0, 1, 0] as [number, number, number] }
    expect(pickSideWalls(box, fromEast)).toEqual({ front: 'w', left: 's', right: 'n' })
  })

  it('an L-shaped room: of the walls facing the same way, the longest one', () => {
    const l: SideWall[] = [
      ...box,
      { id: 'n2', midX: 3, midZ: -0.5, length: 1, dirX: 1, dirZ: 0, normal: { x: 0, z: 1 } },
    ]
    expect(pickSideWalls(l, opening).front).toBe('n')
  })

  it('no walls: nothing to pick', () => {
    expect(pickSideWalls([], opening)).toEqual({ front: null, left: null, right: null })
  })
})

describe('topViewFraming', () => {
  it('stands almost straight above the middle of the room and looks down at it', () => {
    const f = topViewFraming(box, opening, { heightM: 2.7, fovDeg: 50, aspect: 0.5 })!
    expect(f.target[0]).toBeCloseTo(0)
    expect(f.target[2]).toBeCloseTo(0)
    const dx = f.position[0] - f.target[0]
    const dz = f.position[2] - f.target[2]
    const dy = f.position[1] - f.target[1]
    // Nearly vertical, and high enough to clear the wall tops.
    expect(Math.hypot(dx, dz) / dy).toBeLessThan(0.2)
    expect(f.position[1]).toBeGreaterThan(2.7)
    // Kept on the side the room was seen from, so the plan does not spin.
    expect(dz).toBeGreaterThan(0)
  })

  it('no walls: no framing', () => {
    expect(topViewFraming([], opening, { heightM: 2.7, fovDeg: 50, aspect: 1 })).toBeNull()
  })
})
