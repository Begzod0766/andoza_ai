import { describe, it, expect } from 'vitest'
import type { RoomGeometry } from '@/store/types'
import { autoRadiators, RADIATOR_SECTION_GLB, RADIATOR_SECTION_MM, radiatorPose, radiatorWidthMm, roomSectionEstimate, saneRadiators, sectionOffsetsM, suggestedSections, windowSpots } from '@/lib/radiator'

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
    expect(roomSectionEstimate(224)).toBe(125)
    expect(suggestedSections(224)).toBe(40)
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

  it('hangs a steel panel by its own height (2026-12-15)', () => {
    const r = { id: 'a', wallId: 'A', positionMm: 0, sections: 10 }
    expect(radiatorPose(r, room(), { widthMm: 1000, heightMm: 300 })!.y).toBeCloseTo(0.25)
    expect(radiatorPose(r, room(), { widthMm: 1000, heightMm: 900 })!.y).toBeCloseTo(0.55)
  })
})

describe('radiator model (2026-12-06): one CC BY section repeated, as wide as the estimate prices it', () => {
  it('puts one section per pitch, centred on the radiator', () => {
    expect(sectionOffsetsM(1)).toEqual([0])
    const xs = sectionOffsetsM(4)
    expect(xs).toHaveLength(4)
    expect(xs.map((x) => Math.round(x * 1000))).toEqual([-120, -40, 40, 120])
  })

  it('the row spans exactly the width the panel and the estimate use, for every section count', () => {
    for (let n = 1; n <= 40; n++) {
      const xs = sectionOffsetsM(n)
      const span = (xs[n - 1] - xs[0]) * 1000 + RADIATOR_SECTION_MM
      expect(Math.round(span)).toBe(radiatorWidthMm({ sections: n }))
    }
  })

  it('no sections, nothing drawn', () => {
    expect(sectionOffsetsM(0)).toEqual([])
  })

  it('the section model is served by the frontend itself (public/models/cc-by)', () => {
    expect(RADIATOR_SECTION_GLB).toBe('/models/cc-by/radiator-section.glb')
  })
})
