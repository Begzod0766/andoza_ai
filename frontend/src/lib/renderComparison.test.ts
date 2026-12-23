import { describe, expect, it } from 'vitest'
import { compareSamples } from './renderComparison'

function frame(pixel: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(384 * 192 * 4)
  for (let i = 0; i < data.length; i += 4) {
    data.fill(pixel(i / 4 % 384, Math.floor(i / 4 / 384)), i, i + 3)
    data[i + 3] = 255
  }
  return data
}

const stripes = (x: number) => x % 10 < 5 ? 150 : 180
const plain = frame(() => 170)

describe('aligned render comparison', () => {
  it('tolerates brightness, contrast, colour cast and gradual shadows', () => {
    const output = frame((x,y) => stripes(x) * 0.75 + 25 + y / 5)
    for (let i = 0; i < output.length; i += 4) output[i] += 12
    expect(compareSamples(frame(stripes), output).changed).toBe(false)
  })
  it('detects different motifs despite matching colour distribution', () => {
    expect(compareSamples(frame(stripes), frame((_, y) => stripes(y))).changed).toBe(true)
  })
  it('detects a missing object in either direction', () => {
    const object = frame((x,y) => x > 60 && x < 125 && y > 85 && y < 140 ? 50 : 170)
    expect(compareSamples(plain, object).changed).toBe(true)
    expect(compareSamples(object, plain).changed).toBe(true)
  })
  it('flags a small added ceiling light, but not one already present', () => {
    const lit = frame((x,y) => y > 25 && y < 29 && x > 35 && x < 46 ? 255 : 170)
    expect(compareSamples(plain, lit)).toMatchObject({ changed: true, possibleAddedLight: true })
    expect(compareSamples(lit, lit).changed).toBe(false)
  })
  it('does not report unreadable data as a match', () => {
    expect(() => compareSamples(plain, new Uint8ClampedArray())).toThrow()
  })
})
