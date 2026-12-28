import { expect, it } from 'vitest'
import { constrainedHardware, nextQualityLevel, restingDpr, siblingLoad, studioBudget } from './studioQuality'

it('recovers from transient load without dropping effects', () => {
  expect(nextQualityLevel(nextQualityLevel(0, 'decline'), 'incline')).toBe(0)
})
it('does not cycle lighting pipelines when fallback raises FPS', () => {
  let level = nextQualityLevel(nextQualityLevel(0, 'decline'), 'decline')
  for (const signal of ['incline','incline','decline','decline','incline'] as const) {
    level = nextQualityLevel(level, signal)
    expect(level).toBe(2)
  }
})

it('limits dense touch scenes immediately, leaving desktop and small rooms alone', () => {
  expect(studioBudget(true, 43, 0)).toEqual({ dpr: [1, 1.5], contact: false, tier: 'standard' })
  expect(studioBudget(false, 43, 0)).toEqual({ dpr: [1, 2], contact: true, tier: 'standard' })
  expect(studioBudget(true, 15, 0)).toEqual({ dpr: [1, 2], contact: true, tier: 'full' })
  expect(studioBudget(true, 16, 1)).toEqual({ dpr: 1, contact: false, tier: 'standard' })
  expect(studioBudget(false, 1, 2)).toEqual({ dpr: 1, contact: false, tier: 'limited' })
})

it('uses optional hardware hints on touch only and sheds expensive passes on GL retry', () => {
  expect(constrainedHardware({ deviceMemory: 4, hardwareConcurrency: 8 })).toBe(true)
  expect(constrainedHardware({ hardwareConcurrency: 4 })).toBe(true)
  expect(constrainedHardware({ hardwareConcurrency: 8 })).toBe(false)
  expect(constrainedHardware({ deviceMemory: 0 })).toBe(false)
  expect(constrainedHardware({})).toBe(false)
  expect(studioBudget(true, 2, 0, true)).toEqual({ dpr: [1, 1.5], contact: false, tier: 'standard' })
  expect(studioBudget(false, 2, 0, true)).toEqual(studioBudget(false, 2, 0))
  expect(studioBudget(true, 2, 0, false, 1)).toEqual({ dpr: 1, contact: false, tier: 'limited' })
})

it('counts mounted sibling shells and their contents, respecting focus and distance', () => {
  const rooms = Array.from({ length: 8 }, (_, i) => ({
    id: String(i),
    state: { furniture: [{}, { owned: true, removed: true }, { owned: true, replacedBy: 'new' }], lights: [{}] },
  }))
  const placed = [4, 8, 11, 14, 90, 100, 110].map((offsetXM, i) => ({
    id: String(i + 1), offsetXM, offsetZM: 0,
  }))
  expect(siblingLoad(rooms, placed, '0')).toBe(0)
  expect(siblingLoad(rooms, placed, '1')).toBe(2)
  expect(siblingLoad(rooms, placed, '4')).toBe(1)
  expect(siblingLoad(rooms, placed, '5')).toBe(0)
  const all = siblingLoad(rooms, placed, null)
  expect(all).toBe(16)
  expect(studioBudget(true, all, 0).contact).toBe(false)
})

it('caps tablet pixels without increasing a lower density or dropping below 1x at rest', () => {
  expect(restingDpr([1, 2], 430 * 932)).toEqual([1, 2])
  expect(restingDpr([1, 1.5], 768 * 1024)).toEqual([1, 1.5])
  expect(restingDpr([1, 2], 1024 * 1366)).toEqual([1, 1.125])
  expect(restingDpr([1, 2], 1920 * 1200)).toEqual([1, 1])
  expect(restingDpr(1, 390 * 844)).toBe(1)
})
