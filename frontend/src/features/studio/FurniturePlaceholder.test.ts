import { describe, it, expect } from 'vitest'
import { loadingShape } from './loadingShape'
import { appearScale, markWaited, placeholderSize } from './FurniturePlaceholder'

describe('placeholderSize', () => {
  it('uses the catalogue size, and a 60 cm side where it is missing or nonsense', () => {
    expect(placeholderSize(2.1, 0.9, 0.85)).toEqual({ w: 2.1, d: 0.9, h: 0.85 })
    expect(placeholderSize(1.2, 0, undefined)).toEqual({ w: 1.2, d: 0.6, h: 0.6 })
    expect(placeholderSize(NaN, -1, 0.01)).toEqual({ w: 0.6, d: 0.6, h: 0.6 })
  })
})

describe('appearScale', () => {
  it('leaves a piece that never waited alone: reopening a room does not make everything bounce', () => {
    expect(appearScale('never-waited', 0, 0.1)).toBeNull()
  })

  it('grows a model that was waited for from 85% to full size, once', () => {
    markWaited('b')
    const start = appearScale('b', 0, 0)!
    expect(start).toBeCloseTo(0.85)
    expect(appearScale('b', 0, 0.1)!).toBeGreaterThan(start)
    expect(appearScale('b', 0, 0.5)).toBe(1)
    expect(appearScale('b', 0, 0.6)).toBeNull()
  })
})

it.each(['boconcept_hauge_table', 'Divan', 'Karavot', 'Stul', 'Stol', 'Shkaf', 'Torsher', 'Gilam', 'Custom'])(
  'keeps the provisional %s within the original footprint and rests it on the floor', name => {
    const shape = loadingShape(name, { w: 1.8, h: 0.8, d: 1.25 })
    shape.computeBoundingBox()
    const { min, max } = shape.boundingBox!
    expect(min.y).toBeCloseTo(0)
    expect(max.y).toBeCloseTo(0.8)
    expect(max.x - min.x).toBeCloseTo(1.8)
    expect(max.z - min.z).toBeCloseTo(1.25)
    expect(shape.index!.count / 3).toBeLessThan(300)
    shape.dispose()
  },
)
