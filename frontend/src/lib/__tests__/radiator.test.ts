import { describe, it, expect } from 'vitest'
import type { RoomGeometry } from '@/store/types'
import { autoRadiators, radiatorPose, saneRadiators, suggestedSections, windowSpots } from '@/lib/radiator'

/** A 4 × 3 m room (12 m²), one 1.2 m window in the middle of wall A. */
const room = (withWindow = true): RoomGeometry => ({
  walls: [
    { id: 'A', length: 4000, elements: withWindow ? [{ id: 'w', type: 'deraza', width: 1200, height: 1500, sill_height: 900, position: 1400 }] : [] },
    { id: 'B', length: 3000, elements: [] },
    { id: 'C', length: 4000, elements: [] },
    { id: 'D', length: 3000, elements: [] },
  ],
})

let n = 0
const id = () => `r${++n}`

describe('radiator', () => {
  it('suggests one section per ~1.8 m², at least three', () => {
    expect(suggestedSections(12)).toBe(7)
    expect(suggestedSections(18)).toBe(10)
    expect(suggestedSections(2)).toBe(3)
    expect(suggestedSections(0)).toBe(3)
    expect(suggestedSections(500)).toBe(40)
  })

  it('puts one radiator under each window, no wider than it', () => {
    const [r, ...rest] = autoRadiators(room(), id)
    expect(rest).toHaveLength(0)
    expect(r.wallId).toBe('A')
    expect(windowSpots(room())[0].positionMm).toBe(r.positionMm)
    expect(r.sections).toBe(7) // 7 × 80 mm = 560 mm, under a 1200 mm window
  })

  it('with no window, one radiator goes in the middle of the longest wall', () => {
    const [r] = autoRadiators(room(false), id)
    expect(['A', 'C']).toContain(r.wallId)
    expect(r.positionMm).toBe(2000)
    expect(r.sections).toBe(7)
  })

  it('keeps only radiators the estimate prices', () => {
    const ok = { id: 'a', wallId: 'A', positionMm: 100, sections: 6 }
    expect(saneRadiators([ok, { ...ok, wallId: 'Z' }, { ...ok, sections: 0 }, { ...ok, sections: 2.5 }, { ...ok, id: '' }, null], room())).toEqual([ok])
    expect(saneRadiators(undefined, room())).toEqual([])
  })

  it('hangs a radiator on its wall, inside the wall', () => {
    const pose = radiatorPose({ id: 'a', wallId: 'A', positionMm: 0, sections: 10 }, room())
    expect(pose).not.toBeNull()
    expect(pose!.y).toBeCloseTo(0.385)
  })
})
