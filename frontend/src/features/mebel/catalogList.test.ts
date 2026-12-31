import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { getMaterials } from '@/lib/api'
import { catalogList, catalogQuery } from './catalogList'

vi.mock('@/lib/api', () => ({ getMaterials: vi.fn() }))

const list = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `m${from + i}` })) as never
const after = (ms: number, v: never) => () => new Promise<never>((r) => { setTimeout(() => r(v), ms) })
const never = () => new Promise<never>(() => {})
const ask = vi.mocked(getMaterials)

describe('catalogList', () => {
  beforeEach(() => { vi.useFakeTimers(); ask.mockReset() })
  afterEach(() => { vi.useRealTimers() })
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
  const start = () => {
    const outcome = vi.fn(), late = vi.fn()
    catalogList('hdf', late).then((l) => outcome(l.length), (e: Error) => outcome(e.name))
    return { outcome, late }
  }

  it('reads every page, up to five, not just the first 100', async () => {
    ask.mockResolvedValueOnce(list(100)).mockResolvedValueOnce(list(100, 100)).mockResolvedValueOnce(list(37, 200))
    const all = await catalogList('ldsp', vi.fn())
    expect(all).toHaveLength(237)
    expect(all[236].id).toBe('m236')
    expect(ask.mock.calls.map(([p]) => p)).toEqual([1, 2, 3].map((page) => ({ category: 'ldsp', per_page: 100, page })))
    ask.mockReset()
    ask.mockResolvedValue(list(100))
    expect(await catalogList('kromka', vi.fn())).toHaveLength(500)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('no answer for 20 seconds counts as a failure', async () => {
    ask.mockImplementation(never)
    const { outcome } = start()
    await pass(19_900)
    expect(outcome).not.toHaveBeenCalled()
    await pass(200)
    expect(outcome).toHaveBeenCalledWith('TimeoutError')
  })

  it('each page has the time for itself: a slow list is waited for, a lost page is not', async () => {
    ask.mockImplementation((p) => after(15_000, list((p?.page ?? 1) < 5 ? 100 : 1))())
    const slow = start()
    await pass(75_100)
    expect(slow.outcome).toHaveBeenCalledWith(401)
    ask.mockReset()
    ask.mockImplementationOnce(after(15_000, list(100))).mockImplementation(never)
    const lost = start()
    await pass(34_900)
    expect(lost.outcome).not.toHaveBeenCalled()
    await pass(200)
    expect(lost.outcome).toHaveBeenCalledWith('TimeoutError')
  })

  it('a list that comes after the failure is handed over whole', async () => {
    ask.mockImplementationOnce(after(23_000, list(100))).mockImplementationOnce(after(1_000, list(5, 100)))
    const { outcome, late } = start()
    await pass(25_000)
    expect(outcome.mock.calls).toEqual([['TimeoutError']])
    expect(late.mock.calls.map(([l]) => l.length)).toEqual([105])
  })

  it('an error passes through and leaves no timer behind', async () => {
    ask.mockRejectedValueOnce(new Error('x'))
    await expect(catalogList('ldsp', vi.fn())).rejects.toThrow('x')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a late list does not replace a newer one', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    ask.mockImplementationOnce(after(30_000, list(1))).mockImplementationOnce(after(1_000, list(2)))
    client.fetchQuery(catalogQuery('hdf')).catch(() => {})
    await pass(21_000)
    await Promise.all([client.fetchQuery(catalogQuery('hdf')), pass(2_000)])
    await pass(10_000)
    expect(client.getQueryData(catalogQuery('hdf').queryKey)).toHaveLength(2)
    client.clear()
  })
})
