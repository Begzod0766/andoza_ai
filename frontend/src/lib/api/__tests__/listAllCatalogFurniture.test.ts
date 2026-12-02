import { describe, it, expect, vi } from 'vitest'
import { listAllCatalogFurniture, type CatalogFurniture, type CatalogFurnitureParams, type PaginatedCatalogFurniture } from '../catalog'

const row = (i: number): CatalogFurniture => ({
  id: `f${i}`, store_id: null, store_name: null, category: 'x', room_type: 'hammom', placement: 'pol',
  name_uz: i === 100 ? 'Unitaz' : `Model ${i}`, price_uzs: null, glb_url: `/m${i}.glb`, thumbnail_url: null,
  footprint_w: 0.5, footprint_d: 0.5,
})

/** A server holding `total` rows, served `per_page` at a time (capped at 100, as the backend's `le=100`). */
function fakeServer(total: number) {
  const rows = Array.from({ length: total }, (_, i) => row(i))
  return vi.fn(async (p: CatalogFurnitureParams = {}): Promise<PaginatedCatalogFurniture> => {
    const per = Math.min(p.per_page ?? 20, 100)
    const page = p.page ?? 1
    return { items: rows.slice((page - 1) * per, page * per), total, page, per_page: per }
  })
}

describe('listAllCatalogFurniture', () => {
  it('reads every page: the 101st model (the toilet, prod 2026-12-02) is there', async () => {
    const fetchPage = fakeServer(101)
    const all = await listAllCatalogFurniture({ has_model: true }, fetchPage)
    expect(all).toHaveLength(101)
    expect(all.some((f) => f.name_uz === 'Unitaz')).toBe(true)
    expect(fetchPage).toHaveBeenCalledTimes(2)
    expect(fetchPage).toHaveBeenNthCalledWith(1, { has_model: true, page: 1, per_page: 100 })
    expect(fetchPage).toHaveBeenNthCalledWith(2, { has_model: true, page: 2, per_page: 100 })
  })

  it('one request when everything fits on the first page', async () => {
    const fetchPage = fakeServer(40)
    expect(await listAllCatalogFurniture({}, fetchPage)).toHaveLength(40)
    expect(fetchPage).toHaveBeenCalledTimes(1)
  })

  it('stops at an empty page even if total says there is more', async () => {
    const fetchPage = vi.fn(async (p: CatalogFurnitureParams = {}) => ({
      items: p.page === 1 ? [row(1)] : [], total: 500, page: p.page ?? 1, per_page: 100,
    }))
    expect(await listAllCatalogFurniture({}, fetchPage)).toHaveLength(1)
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })

  it('never reads more than the page cap', async () => {
    const fetchPage = fakeServer(100_000)
    const all = await listAllCatalogFurniture({}, fetchPage)
    expect(fetchPage).toHaveBeenCalledTimes(20)
    expect(all).toHaveLength(2000)
  })

  it('a row seen twice (the list shifted between pages) is kept once', async () => {
    const fetchPage = vi.fn(async (p: CatalogFurnitureParams = {}) => ({
      items: p.page === 1 ? Array.from({ length: 100 }, (_, i) => row(i)) : [row(99), row(100)],
      total: 101, page: p.page ?? 1, per_page: 100,
    }))
    const all = await listAllCatalogFurniture({}, fetchPage)
    expect(all.map((f) => f.id)).toEqual(Array.from({ length: 101 }, (_, i) => `f${i}`))
  })
})
