// A clerestory window keeps its real sill in the Studio.
//
// Prod room d69defc2 (2026-12-11): a 4.39 m high office with two windows just
// under the ceiling, sills ~3.64 m and ~3.59 m. The backend capped
// `sill_height` at 2.5 m (now: the room's own ceiling), and the Studio's
// editors capped it at 1800 / 2000 mm — so «+» on such a window pulled it down
// to 2.0 m, and the window editor refused any typed sill above 1.8 m.
import { describe, expect, it } from 'vitest'
import { OPENING_LIMITS, stepValue, windowSillMaxMm } from '@/components/studio/OpeningSizeSteppers'
import { apiGeometryToStoreGeometry, storeGeometryToApiGeometry } from '@/lib/apiRoomGeometry'
import { computeOpeningRect, type WallFrame } from '@/pages/studio/three-d/openingGeometry'

describe('window sill limit', () => {
  it('is the room ceiling less the window height', () => {
    expect(windowSillMaxMm(4390, 700)).toBe(3690)
    expect(windowSillMaxMm(2700, 1200)).toBe(1500)
  })

  it('never goes below 0 or above the absolute cap', () => {
    expect(windowSillMaxMm(2000, 2400)).toBe(0)
    expect(windowSillMaxMm(9000, 300)).toBe(OPENING_LIMITS.sill.max)
  })
})

describe('stepValue', () => {
  it('steps within the limits', () => {
    expect(stepValue(900, 1, 0, 1500, 100)).toBe(1000)
    expect(stepValue(900, -1, 0, 1500, 100)).toBe(800)
    expect(stepValue(1450, 1, 0, 1500, 100)).toBe(1500)
    expect(stepValue(50, -1, 0, 1500, 100)).toBe(0)
  })

  it('«+» does not pull a value that is already above the limit down to it', () => {
    // Before: Math.min(max, value + step) = 2000 for a 3640 mm sill.
    expect(stepValue(3640, 1, 0, 2000, 100)).toBe(3640)
    // «−» still moves it down by one step.
    expect(stepValue(3640, -1, 0, 2000, 100)).toBe(3540)
  })
})

describe('a 3.64 m sill through the Studio', () => {
  it('survives the API ↔ store round trip', () => {
    const store = apiGeometryToStoreGeometry({
      walls: [
        { id: 'A', length: 4, elements: [{ type: 'deraza', width: 1.2, height: 0.703, sill_height: 3.64, position: 0.5 }] },
        { id: 'B', length: 3, elements: [] },
        { id: 'C', length: 4, elements: [] },
        { id: 'D', length: 3, elements: [] },
      ],
    } as never)!
    const el = store.walls[0].elements[0]
    expect(el.sill_height).toBe(3640)
    expect(el.height).toBe(703)
    const back = storeGeometryToApiGeometry(store)
    expect(back.walls[0].elements[0].sill_height).toBeCloseTo(3.64, 6)
  })

  it('a window placed high on a 4.39 m wall keeps its sill', () => {
    const g = { length: 4, alongM: () => 2 } as unknown as WallFrame
    const { sill_height } = computeOpeningRect(g, { x: 0, y: 4.0, z: 0 }, 1200, 700, false, 4.39)
    expect(sill_height).toBe(3650)
  })
})
