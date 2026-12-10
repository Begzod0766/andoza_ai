import { describe, it, expect } from 'vitest'
import { FLOOR_COLORS, floorBaseColor } from './constants'

describe('floorBaseColor', () => {
  it("the old floor's colour (render-only) wins over the type's", () => {
    expect(floorBaseColor({ floorType: 'laminate', renderFloorColor: '#7A5A3A' })).toBe('#7A5A3A')
  })
  it("else the type's colour, else parquet's", () => {
    expect(floorBaseColor({ floorType: 'tile' })).toBe(FLOOR_COLORS.tile)
    expect(floorBaseColor({ floorType: 'nope' as never })).toBe(FLOOR_COLORS.parquet)
  })
})
