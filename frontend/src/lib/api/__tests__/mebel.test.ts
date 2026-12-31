import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { getCatalogMaterials } from '../mebel'
import { getMaterials } from '../materials'

vi.mock('../materials', () => ({ getMaterials: vi.fn() }))

const page = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `m${from + i}` }))

describe('getCatalogMaterials', () => {
  // in braces: what a beforeEach returns is run, and waited for, after the test
  beforeEach(() => { vi.mocked(getMaterials).mockReset() })

  it('reads every page, not just the first 100', async () => {
    vi.mocked(getMaterials)
      .mockResolvedValueOnce(page(100) as never)
      .mockResolvedValueOnce(page(100, 100) as never)
      .mockResolvedValueOnce(page(7, 200) as never)
    const all = await getCatalogMaterials('ldsp')
    expect(all).toHaveLength(207)
    expect(vi.mocked(getMaterials).mock.calls.map(c => c[0])).toEqual([
      { category: 'ldsp', per_page: 100, page: 1 },
      { category: 'ldsp', per_page: 100, page: 2 },
      { category: 'ldsp', per_page: 100, page: 3 },
    ])
  })

  it('stops at 500 products', async () => {
    vi.mocked(getMaterials).mockImplementation(async (p) => page(100, ((p?.page ?? 1) - 1) * 100) as never)
    expect(await getCatalogMaterials('kromka')).toHaveLength(500)
    expect(getMaterials).toHaveBeenCalledTimes(5)
  })

  describe('a request that gets no answer', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('is given up after 20 seconds and cancelled', async () => {
      vi.mocked(getMaterials).mockImplementation(() => new Promise(() => {}))
      const outcome = vi.fn()
      getCatalogMaterials('hdf').then(outcome, (e: Error) => outcome(e.name))
      await vi.advanceTimersByTimeAsync(19_900)
      expect(outcome).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(200)
      expect(outcome).toHaveBeenCalledWith('TimeoutError')
      expect(vi.mocked(getMaterials).mock.calls[0][1]?.aborted).toBe(true)
    })

    it('a slow connection has the time for each page', async () => {
      vi.mocked(getMaterials).mockImplementation((p) => new Promise((r) => { setTimeout(() => r(page((p?.page ?? 1) < 3 ? 100 : 1) as never), 15_000) }))
      const all = getCatalogMaterials('ldsp')
      await vi.advanceTimersByTimeAsync(45_000)
      expect(await all).toHaveLength(201)
      expect(vi.getTimerCount()).toBe(0)
    })
  })
})
