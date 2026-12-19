import { describe, it, expect } from 'vitest'
import { floorMaterialParams } from './floorMaterials'

describe('floor product list query (seller tiles 2026-12-12)', () => {
  it('asks for floor tiles only when the floor is tile', () => {
    expect(floorMaterialParams('plitka', 'oq')).toEqual({ category: 'plitka', surface: 'pol', q: 'oq', per_page: 20 })
  })

  it('leaves parquet and laminate unfiltered by surface', () => {
    expect(floorMaterialParams('parket', '')).toEqual({ category: 'parket', q: undefined, per_page: 20 })
    expect(floorMaterialParams('laminat', '')).not.toHaveProperty('surface')
  })
})
