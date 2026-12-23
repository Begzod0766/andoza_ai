import { describe, expect, it } from 'vitest'
import { averageHex, textureProfile } from '@/lib/textureColour'

describe('averageHex', () => {
  it('averages opaque pixels and skips transparent ones', () => {
    const px = [200, 100, 0, 255, 0, 100, 200, 255, 255, 255, 255, 0]
    expect(averageHex(px)).toBe('#646464')
  })
  it('gives null for an image with no opaque pixel', () => {
    expect(averageHex([1, 2, 3, 0])).toBeNull()
  })
})

describe('textureProfile', () => {
  it('gives the mean, the darkest and lightest 8 % and the luminance spread', () => {
    // 100 pixels: 50 at 200, 42 at 210, 8 at 150 (the drawing).
    const px: number[] = []
    const push = (v: number, n: number) => { for (let i = 0; i < n; i++) px.push(v, v, v, 255) }
    push(200, 50); push(210, 42); push(150, 8)
    const p = textureProfile(px)!
    expect(p.dark).toBe('#969696')
    expect(p.light).toBe('#d2d2d2')
    expect(p.base).toBe('#c8c8c8')
    expect(p.std).toBeGreaterThan(14)
    expect(p.std).toBeLessThan(16)
  })

  it('skips transparent pixels and gives null for none', () => {
    expect(textureProfile([1, 2, 3, 0])).toBeNull()
    expect(textureProfile([100, 100, 100, 255, 0, 0, 0, 0])).toMatchObject({ base: '#646464', std: 0 })
  })
})

it('separates small coloured accents from the pale base and ignores isolated noise', () => {
  const paper = Array(980).fill([240, 240, 240, 255])
  const data = [...paper, ...Array(10).fill([145, 180, 211, 255]), ...Array(9).fill([100, 150, 100, 255]), [255, 0, 0, 255]]
  expect(textureProfile(data.flat())?.accents).toEqual(['#91b4d3', '#649664'])
})
