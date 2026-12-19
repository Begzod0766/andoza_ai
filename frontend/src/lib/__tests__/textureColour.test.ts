import { describe, expect, it } from 'vitest'
import { averageHex } from '@/lib/textureColour'

describe('averageHex', () => {
  it('averages opaque pixels and skips transparent ones', () => {
    const px = [200, 100, 0, 255, 0, 100, 200, 255, 255, 255, 255, 0]
    expect(averageHex(px)).toBe('#646464')
  })
  it('gives null for an image with no opaque pixel', () => {
    expect(averageHex([1, 2, 3, 0])).toBeNull()
  })
})
