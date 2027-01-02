/**
 * An edit of an own model made with no connection, and a second tab opened meanwhile, which has it waiting as well
 * (K-3 and M-3 of the check of PR #721). Once the first tab had sent it, and a newer one after it, the second sent
 * the old one over that: 800 was 700 again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { UserModelOut } from '@/lib/api'
import type { AuthUser } from '@/store/authStore'

vi.mock('@/lib/modelDb', () => ({
  getModelFromDb: async () => new ArrayBuffer(8), saveModelToDb: async () => {}, deleteModelFromDb: async () => {}, arrayBufferToBlobUrl: () => 'blob:x',
}))

let server: UserModelOut[]
let patches: string[]
let offline: boolean
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 15)) })

/** One more tab of this browser, with the studio open. */
async function openTab() {
  vi.resetModules()
  const { useRoomStore } = await import('@/store/roomStore')
  const { useAuthStore } = await import('@/store/authStore')
  const { queryClient } = await import('@/lib/queryClient')
  const { useRestoreUserModels } = await import('../useRestoreUserModels')
  const { sendModelEdits } = await import('@/lib/modelEdits')
  queryClient.setDefaultOptions({ queries: { staleTime: 300_000, retry: false } })
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  const page = renderHook(() => useRestoreUserModels(), { wrapper })
  await settle()
  const a = () => useRoomStore.getState().userFurniture.find((e) => e.id === 'a')!
  const edit = async (change: () => void, id = 'a') => { act(() => { change(); void sendModelEdits(id) }); await settle() }
  return {
    a, said: () => [a().priceUzs, a().category, Object.keys(a().unsent ?? {})],
    price: (p: number, id = 'a') => edit(() => useRoomStore.getState().setUserFurniturePrice(id, p), id),
    kind: (k: 'shkaf') => edit(() => useRoomStore.getState().setUserFurnitureCategory('a', k)),
    ceiling: async (mm: number) => { act(() => useRoomStore.getState().setCeilingHeight(mm)); await settle() },
    /** The person comes back to it. */
    back: async () => { await act(async () => { await queryClient.refetchQueries({ queryKey: ['user-models'] }) }); await settle() },
    close: () => page.unmount(),
  }
}
type Tab = Awaited<ReturnType<typeof openTab>>

beforeEach(() => {
  localStorage.clear()
  const row = (id: string): UserModelOut => ({
    id, name: `Divan ${id}`, category: 'divan', placement: 'pol', price_uzs: 600, scale: 1, size_w_m: 1, size_d_m: 1, size_h_m: 1,
    has_textures: false, url: `https://files/${id}.glb`, thumbnail_url: null, content_type: 'model/gltf-binary', size_bytes: 1, created_at: '2027-01-01T00:00:00Z',
  })
  server = [row('a'), row('b')]
  patches = []
  offline = false
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    if (offline) throw new TypeError('Failed to fetch')
    const id = /\/user-models\/(\w+)$/.exec(String(input))?.[1]
    if (init?.method === 'PATCH') {
      if (id === 'a') patches.push(String(init.body))
      server = server.map((r) => (r.id === id ? { ...r, ...JSON.parse(String(init.body)) } : r))
    }
    const body = init?.method === 'PATCH' ? server.find((r) => r.id === id) : String(input).endsWith('/user-models') ? server : {}
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

/** 700 set in `first` with no connection; `second` opened then, where it waits too; `first` is back, and has sent it. */
async function sentByTheFirst(): Promise<[Tab, Tab]> {
  const first = await openTab()
  offline = true
  await first.price(700)
  const second = await openTab()
  expect(second.said()).toEqual([700, 'divan', ['priceUzs']])
  offline = false
  await first.back()
  expect(server[0].price_uzs).toBe(700)
  return [first, second]
}

it('the newer price of the first tab stays, and comes to the second', async () => {
  const [first, second] = await sentByTheFirst()
  await first.price(800)
  await second.back()
  expect(second.said()).toEqual([800, 'divan', []])
  expect(server[0].price_uzs).toBe(800)
  expect(patches).toEqual(['{"price_uzs":700}', '{"price_uzs":800}'])
})

it('so does one of another device, whatever else was edited in the first since', async () => {
  const [first, second] = await sentByTheFirst()
  await first.kind('shkaf')
  await first.price(5, 'b')
  server = server.map((r) => ({ ...r, price_uzs: 900 }))
  await second.back()
  expect(second.said()).toEqual([900, 'shkaf', []])
  expect(server[0].price_uzs).toBe(900)
})

it('another thing edited in the second tab goes alone, and the price there is the server\'s again', async () => {
  const [first, second] = await sentByTheFirst()
  await first.price(800)
  await second.kind('shkaf')
  expect(patches.slice(2)).toEqual(['{"category":"shkaf"}'])
  expect(server[0]).toMatchObject({ price_uzs: 800, category: 'shkaf' })
  expect(second.said()).toEqual([800, 'shkaf', []])
})

it('the second tab writes its shelf to the device, and that one is opened: nothing old is sent', async () => {
  const [first, second] = await sentByTheFirst()
  await first.price(800)
  await second.ceiling(2850)
  first.close()
  second.close()
  const third = await openTab()
  await third.back()
  expect(third.said()).toEqual([800, 'divan', []])
  expect(server[0].price_uzs).toBe(800)
})

it('a price set in the second tab since goes, over that of the first', async () => {
  const [, second] = await sentByTheFirst()
  offline = true
  await second.price(750)
  offline = false
  await second.back()
  expect(server[0].price_uzs).toBe(750)
  expect(second.said()).toEqual([750, 'divan', []])
})

it('a device that keeps nothing: the edit goes all the same', async () => {
  const first = await openTab()
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
  await first.price(700)
  await first.price(800)
  full.mockRestore()
  expect(server[0].price_uzs).toBe(800)
  expect(first.said()).toEqual([800, 'divan', []])
})

// N-2 of the recheck of PR #721: the newer price counted as older than the one before it, and went without a word.
describe('the clock is put back between two edits', () => {
  const twoHoursAhead = () => { const now = Date.now.bind(Date), ahead = vi.spyOn(Date, 'now').mockImplementation(() => now() + 7_200_000); return () => ahead.mockRestore() }

  it('and the page opened again: the second one goes', async () => {
    const putRight = twoHoursAhead()
    const before = await openTab()
    await before.price(700)
    before.close()
    putRight()
    const page = await openTab()
    await page.price(900)
    expect(patches).toEqual(['{"price_uzs":700}', '{"price_uzs":900}'])
    await page.back()
    expect([server[0].price_uzs, page.said()]).toEqual([900, [900, 'divan', []]])
    await page.price(950)
    expect([server[0].price_uzs, page.said()]).toEqual([950, [950, 'divan', []]])
  })

  it('made in two tabs, neither sent yet: the second one goes', async () => {
    const putRight = twoHoursAhead()
    const first = await openTab()
    const second = await openTab()
    offline = true
    await first.price(700)
    putRight()
    await second.price(900)
    offline = false
    await first.back()
    await second.back()
    await first.back()
    expect(patches).toEqual(['{"price_uzs":700}', '{"price_uzs":900}'])
    expect([first.said(), second.said()]).toEqual([[900, 'divan', []], [900, 'divan', []]])
  })

  it('what is kept of the time is damaged: the edit goes', async () => {
    const page = await openTab()
    await page.price(700)
    Object.keys(localStorage).filter((k) => k.includes('edit-clock')).forEach((k) => localStorage.setItem(k, 'x'))
    await page.price(900)
    expect([server[0].price_uzs, page.said()]).toEqual([900, [900, 'divan', []]])
  })
})
