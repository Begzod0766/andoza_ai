import { expect, it } from 'vitest'
import { nextQualityLevel, studioBudget } from './studioQuality'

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
  expect(studioBudget(true, 43, 0)).toEqual({ dpr: [1, 1.5], contact: false })
  expect(studioBudget(false, 43, 0)).toEqual({ dpr: [1, 2], contact: true })
  expect(studioBudget(true, 15, 0)).toEqual({ dpr: [1, 2], contact: true })
  expect(studioBudget(true, 16, 1)).toEqual({ dpr: 1, contact: false })
  expect(studioBudget(false, 1, 2)).toEqual({ dpr: 1, contact: false })
})
