import { afterEach, expect, it, vi } from 'vitest'
import { editTime } from '@/lib/editTime'

afterEach(() => vi.restoreAllMocks())

it('no two edits have one time, on a device that keeps nothing too', () => {
  vi.spyOn(Date, 'now').mockReturnValue(1000)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
  const [first, second, third] = [editTime(), editTime(), editTime()]
  expect([second > first, third > second]).toEqual([true, true])
})
