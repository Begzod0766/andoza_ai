import { describe, it, expect } from 'vitest'
import { buildScanEntries } from '@/lib/scanImport'
import type { ScanMatchItem, ScanCatalogPick } from '@/lib/api/rooms'
import type { CatalogFurniture } from '@/lib/api'

const pick = (id: string, placement: ScanCatalogPick['placement'] = 'pol'): ScanCatalogPick => ({
  furniture_id: id, name: id, category: 'divan', placement, footprint_w: 2, footprint_d: 1, height_cm: 80, price_uzs: 1, thumbnail_url: null,
})
const item = (o: Partial<ScanMatchItem>): ScanMatchItem => ({
  index: 0, category: 'sofa', kind: 'furniture', label: 'Sofa', size_m: { width: 2, depth: 1, height: 0.8 }, confidence: 'high',
  default_checked: true, size_differs: false, x_mm: 100, y_mm: 200, rotation: 90, scale: null, wall_id: null, position_mm: null,
  match: pick('sofa1'), alternatives: [pick('sofa2')], ...o,
})
const cat = (id: string, name: string, placement: CatalogFurniture['placement'] = 'pol') =>
  ({ id, name_uz: name, placement, footprint_w: 2, footprint_d: 1, height_cm: 80 }) as CatalogFurniture
const catalog = [cat('sofa1', 'Sofa One'), cat('sofa2', 'Sofa Two'), cat('shelf', 'Shelf', 'devor')]
let n = 0
const newId = () => `id${++n}`

describe('buildScanEntries', () => {
  it('maps a furniture item', () => {
    const r = buildScanEntries([item({})], [{ index: 0, furnitureId: 'sofa1' }], catalog, newId)
    expect(r.furniture).toEqual([{ id: expect.any(String), furniture_id: 'sofa1', x: 100, y: 200, rotation: 90, owned: true, scanIndex: 0, name: 'Sofa One' }])
    expect(r.furniture[0]).not.toHaveProperty('scaleOverride')
  })
  it('adds scale only when given, uses chosen alternative', () => {
    const r = buildScanEntries([item({ scale: 1.2 })], [{ index: 0, furnitureId: 'sofa2' }], catalog, newId)
    expect(r.furniture[0]).toMatchObject({ furniture_id: 'sofa2', scaleOverride: 1.2 })
  })
  it('hangs a devor piece on its wall', () => {
    const r = buildScanEntries([item({ wall_id: 'w1', match: pick('shelf', 'devor') })], [{ index: 0, furnitureId: 'shelf' }], catalog, newId, new Set(), 3000)
    expect(r.furniture[0].wallId).toBe('w1')
    // 800 mm tall, middle at 1500: bottom at 1100 whatever the ceiling; a low ceiling clamps
    expect(r.furniture[0].elevationMm).toBe(1100)
    const low = buildScanEntries([item({ wall_id: 'w1', match: pick('shelf', 'devor') })], [{ index: 0, furnitureId: 'shelf' }], catalog, newId, new Set(), 2000)
    expect(low.furniture[0].elevationMm).toBe(1100)
    const tall = buildScanEntries([item({ wall_id: 'w1', match: { ...pick('shelf', 'devor'), height_cm: 190 } })], [{ index: 0, furnitureId: 'shelf' }], [{ ...cat('shelf', 'Shelf', 'devor'), height_cm: 190 } as CatalogFurniture], newId, new Set(), 3000)
    expect(tall.furniture[0].elevationMm).toBe(550)
    const tallLow = buildScanEntries([item({ wall_id: 'w1', match: { ...pick('shelf', 'devor'), height_cm: 190 } })], [{ index: 0, furnitureId: 'shelf' }], [{ ...cat('shelf', 'Shelf', 'devor'), height_cm: 190 } as CatalogFurniture], newId, new Set(), 2100)
    expect(tallLow.furniture[0].elevationMm).toBe(200)
    expect(r.furniture[0].onCeiling).toBeUndefined()
  })
  it('skips a devor match with no wall', () => {
    const r = buildScanEntries([item({ wall_id: null, match: pick('shelf', 'devor') })], [{ index: 0, furnitureId: 'shelf' }], catalog, newId)
    expect(r.furniture).toEqual([])
  })
  it('maps washer and kitchen sink', () => {
    const r = buildScanEntries(
      [item({ index: 1, kind: 'washer', wall_id: 'w2', position_mm: 500, match: null }),
       item({ index: 2, kind: 'kitchen_sink', wall_id: 'w3', position_mm: 700, match: null })],
      [{ index: 1, furnitureId: null }, { index: 2, furnitureId: null }], catalog, newId)
    expect(r.washers).toEqual([
      { id: expect.any(String), wallId: 'w2', positionMm: 500, owned: true, scanIndex: 1 },
      { id: expect.any(String), wallId: 'w3', positionMm: 700, owned: true, scanIndex: 2, kind: 'kitchen_sink' },
    ])
  })
  it('a washer line marked «Idish yuvish» becomes a dishwasher, narrow under 0.5 m', () => {
    const r = buildScanEntries(
      [item({ index: 1, kind: 'washer', wall_id: 'w2', position_mm: 500, match: null, size_m: { width: 0.6, depth: 0.6, height: 0.85 } }),
       item({ index: 2, kind: 'washer', wall_id: 'w2', position_mm: 1500, match: null, size_m: { width: 0.45, depth: 0.6, height: 0.85 } })],
      [{ index: 1, furnitureId: null, machine: 'dishwasher' }, { index: 2, furnitureId: null, machine: 'dishwasher' }], catalog, newId)
    expect(r.washers).toEqual([
      { id: expect.any(String), wallId: 'w2', positionMm: 500, owned: true, scanIndex: 1, kind: 'dishwasher', widthMm: 600 },
      { id: expect.any(String), wallId: 'w2', positionMm: 1500, owned: true, scanIndex: 2, kind: 'dishwasher', widthMm: 450 },
    ])
  })
  it('skips unpicked, unrecognised, no-pick furniture and existing scanIndex', () => {
    const items = [item({ index: 0 }), item({ index: 1, kind: 'unrecognised', match: null }), item({ index: 2 }), item({ index: 3 })]
    const r = buildScanEntries(items, [{ index: 1, furnitureId: null }, { index: 2, furnitureId: null }, { index: 3, furnitureId: 'sofa1' }], catalog, newId, new Set([3]))
    expect(r.furniture).toEqual([])
    expect(r.washers).toEqual([])
  })
})
