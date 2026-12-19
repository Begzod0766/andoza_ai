import { describe, it, expect } from 'vitest'
import type { RoomGeometry } from '@/store/types'
import { scanLights } from '../scanLights'

/** 4 × 3 m, walls A–D: plan millimetres run 0…4000 by 0…3000. */
const rect: RoomGeometry = {
  walls: [
    { id: 'A', length: 4000, elements: [] }, { id: 'B', length: 3000, elements: [] },
    { id: 'C', length: 4000, elements: [] }, { id: 'D', length: 3000, elements: [] },
  ],
}
let n = 0
const id = () => `l${++n}`

describe('scanLights', () => {
  it('one chandelier in the middle, the spots on a ring 0.5 m in from the walls (f6bae692: 1 + 8)', () => {
    const out = scanLights({ chandeliers: 1, spots: 8 }, rect, id)
    const [ch, ...spots] = out
    expect(ch).toMatchObject({ type: 'chandelier', xMm: 2000, zMm: 1500, fromScan: true, owned: true })
    expect(spots).toHaveLength(8)
    for (const s of spots) {
      expect(s.type).toBe('downlight')
      expect(s.fromScan).toBe(true)
      expect(s.owned).toBe(true)
      const onX = s.xMm === 500 || s.xMm === 3500
      const onZ = s.zMm === 500 || s.zMm === 2500
      expect(onX || onZ).toBe(true)
      expect(s.xMm).toBeGreaterThanOrEqual(500)
      expect(s.xMm).toBeLessThanOrEqual(3500)
      expect(s.zMm).toBeGreaterThanOrEqual(500)
      expect(s.zMm).toBeLessThanOrEqual(2500)
    }
    expect(new Set(out.map((l) => l.id)).size).toBe(out.length)
  })

  it('two chandeliers share the long side', () => {
    const out = scanLights({ chandeliers: 2, spots: 0 }, rect, id)
    expect(out.map((l) => [l.xMm, l.zMm])).toEqual([[1333, 1500], [2667, 1500]])
  })

  it('nothing counted, junk or no walls: no lights', () => {
    expect(scanLights(null, rect, id)).toEqual([])
    expect(scanLights({ chandeliers: 0, spots: 0 }, rect, id)).toEqual([])
    expect(scanLights({ chandeliers: Number.NaN, spots: -3 }, rect, id)).toEqual([])
    expect(scanLights({ chandeliers: 1, spots: 1 }, { walls: [] }, id)).toEqual([])
  })

  it('caps the count', () => {
    expect(scanLights({ chandeliers: 40, spots: 500 }, rect, id)).toHaveLength(66)
  })

  // office 24fffda9 (2026-12-19): a six-sided room turned 61° in the plan. One spot was put on the
  // ring's far corner, outside the room, and dropped: state.lights stayed empty.
  const office: RoomGeometry = {
    walls: [
      { id: '0', length: 6500, elements: [] }, { id: '1', length: 3599, elements: [] },
      { id: '2', length: 3201, elements: [] }, { id: '3', length: 400, elements: [] },
      { id: '4', length: 3301, elements: [] }, { id: '5', length: 4000, elements: [] },
    ],
    vertices: [[3122, 7430], [0, 1729], [3157, 0], [4695, 2807], [5045, 2614], [6631, 5509]],
  } as RoomGeometry
  it('every counted spot is drawn in a room that is no rectangle (office 24fffda9)', () => {
    expect(scanLights({ chandeliers: 0, spots: 1 }, office, id)).toHaveLength(1)
    expect(scanLights({ chandeliers: 0, spots: 9 }, office, id)).toHaveLength(9)
  })
})
