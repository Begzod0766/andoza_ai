import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCatalogMaterials } from '@/lib/api'
import { catalogList } from './catalogList'

vi.mock('@/lib/api', () => ({ getCatalogMaterials: vi.fn() }))

describe('catalogList', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('a list with no answer counts as failed after 20 seconds', async () => {
    vi.mocked(getCatalogMaterials).mockReturnValue(new Promise(() => {}))
    const outcome = vi.fn()
    catalogList('hdf').then(outcome, (e: Error) => outcome(e.name))
    await vi.advanceTimersByTimeAsync(19_900)
    expect(outcome).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    expect(outcome).toHaveBeenCalledWith('TimeoutError')
  })

  it('an answer or an error passes through, and leaves no timer behind', async () => {
    vi.mocked(getCatalogMaterials).mockResolvedValueOnce([{ id: 'h' }] as never).mockRejectedValueOnce(new Error('x'))
    expect(await catalogList('hdf')).toEqual([{ id: 'h' }])
    await expect(catalogList('ldsp')).rejects.toThrow('x')
    expect(vi.mocked(getCatalogMaterials).mock.calls.slice(-2)).toEqual([['hdf'], ['ldsp']])
    expect(vi.getTimerCount()).toBe(0)
  })
})
