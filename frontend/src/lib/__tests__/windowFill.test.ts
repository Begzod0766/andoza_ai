import { expect, it } from 'vitest'
import { windowFills } from '../windowFill'
import type { RoomGeometry } from '@/store/types'

function room(widths: number[]): RoomGeometry {
  return { walls: ['A', 'B', 'C', 'D'].map((id, index) => ({
    id, length: 4000, elements: widths[index] ? [{
      id, type: 'deraza', width: widths[index], height: 1500, sill_height: 800, position: 300,
    }] : [],
  })) }
}

// Recover the cosine-weighted contribution of the two lights as seen by A/B/C/D.
function projected(plan: RoomGeometry | null) {
  const fills = windowFills(plan, 16)
  expect(fills).toHaveLength(2)
  return [[0, 1], [-1, 0], [0, -1], [1, 0]].map(([x, z]) =>
    fills.reduce((sum, { position: [px, py, pz], strength }) => {
      expect(py).toBe(0)
      return sum + strength * Math.max(0, (x * px + z * pz) / Math.hypot(px, pz))
    }, 0),
  )
}

it('keeps the neutral rig for shared scenes, balanced windows, doors and opaque shop photos', () => {
  const plan = room([1500, 1200, 1500, 1200])
  plan.walls[1].elements[0].type = 'eshik'
  plan.walls[3].elements[0].shopPhotoUrl = '/opaque.jpg'
  expect(projected(plan)).toEqual([1, 0, 1, 0])
  expect(projected(null)).toEqual([1, 0, 1, 0])
})

it('lights the opposite wall and preserves the calibrated mean and extrema for every window orientation', () => {
  for (let i = 0; i < 4; i++) {
    const widths = [0, 0, 0, 0]
    widths[i] = 1500
    const walls = projected(room(widths))
    expect(walls[(i + 2) % 4]).toBeGreaterThan(walls[i])
    expect(walls[(i + 2) % 4]).toBeGreaterThan(walls[(i + 1) % 4])
    expect(walls.reduce((a, b) => a + b)).toBeCloseTo(2)
    expect(Math.min(...walls)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...walls)).toBeLessThanOrEqual(1)
  }
})

it('scales with pane area and caps the contribution of very large windows', () => {
  const [, , , small] = projected(room([0, 300]))
  const [, , , large] = projected(room([0, 1500]))
  expect(small).toBeGreaterThan(0)
  expect(small).toBeLessThan(large)
  expect(projected(room([0, 3500]))[3]).toBeCloseTo(large)
})
