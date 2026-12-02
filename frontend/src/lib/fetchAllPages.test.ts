import { describe, expect, it, vi } from 'vitest'
import { fetchAllPages } from './fetchAllPages'

const page = (items: number[], total: number, p: number, perPage = 100) => ({ items, total, page: p, per_page: perPage })

describe('fetchAllPages', () => {
  it('returns one page when it holds the whole total', async () => {
    const fetchPage = vi.fn().mockResolvedValue(page([1, 2, 3], 3, 1))
    await expect(fetchAllPages(fetchPage)).resolves.toEqual([1, 2, 3])
    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(fetchPage).toHaveBeenCalledWith(1)
  })

  // Prod QA 2026-12-02 (#451): 101 models with a 3-D file, the Studio read only the first 100,
  // and the 101st — the only «Unitaz» — never reached the bathroom's Santexnika ring.
  it('keeps reading pages until it has the total (101 rows, 100 a page)', async () => {
    const first = Array.from({ length: 100 }, (_, i) => i)
    const fetchPage = vi.fn((p: number) => Promise.resolve(p === 1 ? page(first, 101, 1) : page([100], 101, 2)))
    const all = await fetchAllPages(fetchPage)
    expect(all).toHaveLength(101)
    expect(all[100]).toBe(100)
    expect(fetchPage.mock.calls.map((c) => c[0])).toEqual([1, 2])
  })

  it('stops on an empty page even if the total says more (rows deleted meanwhile)', async () => {
    const fetchPage = vi.fn((p: number) => Promise.resolve(p === 1 ? page([1, 2], 5, 1, 2) : page([], 5, p, 2)))
    await expect(fetchAllPages(fetchPage)).resolves.toEqual([1, 2])
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })

  it('never reads more than maxPages', async () => {
    const fetchPage = vi.fn((p: number) => Promise.resolve(page([p], 1_000_000, p, 1)))
    await expect(fetchAllPages(fetchPage, 3)).resolves.toEqual([1, 2, 3])
    expect(fetchPage).toHaveBeenCalledTimes(3)
  })

  it('fails when a page fails, so the query reports an error instead of a partial list', async () => {
    const fetchPage = vi.fn((p: number) => (p === 1 ? Promise.resolve(page([1], 2, 1, 1)) : Promise.reject(new Error('boom'))))
    await expect(fetchAllPages(fetchPage)).rejects.toThrow('boom')
  })
})
