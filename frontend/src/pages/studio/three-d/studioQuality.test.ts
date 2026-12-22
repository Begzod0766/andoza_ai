import { expect, it } from 'vitest'
import { nextQualityLevel } from './studioQuality'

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
