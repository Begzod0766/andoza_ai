import { afterEach, describe, expect, it } from 'vitest'
import { measuredFootprints } from './furnitureNudge'
import { placedSizeM, sizeLabelM } from './placedSize'

afterEach(() => measuredFootprints.clear())

describe('placedSizeM', () => {
  it('keeps the catalogue size when the piece has one', () => {
    measuredFootprints.set('a', { hw: 1, hd: 1 })
    expect(placedSizeM('a', 1.2, 0.6)).toEqual({ w: 1.2, d: 0.6 })
  })

  it('reads what the 3D view measured for a piece with no catalogue size (chair 10824)', () => {
    measuredFootprints.set('chair', { hw: 0.2733, hd: 0.2763 })
    const size = placedSizeM('chair', 0, 0)
    expect(size?.w).toBeCloseTo(0.5466, 4)
    expect(size?.d).toBeCloseTo(0.5526, 4)
    expect(sizeLabelM(size)).toBe('0.55×0.55 m')
  })

  it('says «—» before the model has been measured, never 0×0', () => {
    expect(placedSizeM('chair', 0, 0)).toBeNull()
    expect(sizeLabelM(null)).toBe('—')
  })
})
