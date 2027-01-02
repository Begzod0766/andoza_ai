/**
 * Two tabs of one browser, each with its own store, sign-in and shelf hook, on one localStorage: what one
 * of them did to the user's own models is on the device still after the other has gone on working.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { UserModelOut } from '@/lib/api'
import type { AuthUser } from '@/store/authStore'
import type { UserFurnitureEntry } from '@/store/types'

vi.mock('@/lib/modelDb', () => ({
  getModelFromDb: vi.fn(async () => new ArrayBuffer(4)), saveModelToDb: vi.fn(async () => {}),
  deleteModelFromDb: vi.fn(async () => {}), arrayBufferToBlobUrl: () => 'blob:x',
}))

const KEY = 'andoza-ai-room-draft'
const row = (id: string, over: Partial<UserModelOut> = {}): UserModelOut => ({
  id, name: `Model ${id}`, category: null, placement: null, price_uzs: null, scale: 1,
  size_w_m: 1, size_d_m: 1, size_h_m: 1, has_textures: false, url: `https://files/${id}.glb`,
  thumbnail_url: null, content_type: 'model/gltf-binary', size_bytes: 10, created_at: '2027-01-01T00:00:00Z', ...over,
})
const made = (over: Partial<UserModelOut> = {}) => row('m', { mebel_part: 'floor', mebel_project_id: 'p1', version: 1, ...over })
/** Taken off a model here: no row of the server's tells of it. */
const part: UserFurnitureEntry = {
  id: 'part', name: 'Eshik', emoji: '', blobId: 'part', modelPath: 'blob:part', scale: 1, sizeM: { w: 1, d: 1, h: 1 }, hasTextures: false,
}
const kept = () => JSON.parse(localStorage.getItem(KEY)!).state
const shelf = () => kept().userFurniture.map((e: UserFurnitureEntry) => e.id)

let server: UserModelOut[]
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })

/** A page of the Studio, opened (or read again) as it is now on the device. */
async function openStudio() {
  vi.resetModules()
  const { useRoomStore } = await import('@/store/roomStore')
  const { useAuthStore } = await import('@/store/authStore')
  const { queryClient } = await import('@/lib/queryClient')
  const { useRestoreUserModels } = await import('../useRestoreUserModels')
  queryClient.setDefaultOptions({ queries: { staleTime: 300_000, retry: false } })
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  const page = renderHook(() => useRestoreUserModels(), { wrapper })
  await settle()
  return {
    now: () => useRoomStore.getState(),
    ids: () => useRoomStore.getState().userFurniture.map((e) => e.id),
    /** The list is read again, as on a focus; the event itself would reach both tabs, which share one window here. */
    comeBack: async () => { await act(async () => { await queryClient.refetchQueries({ queryKey: ['user-models'] }) }); await settle() },
    close: () => page.unmount(),
  }
}

// resetModules creates a fresh persist listener per simulated tab. Close those tabs together
// so dispatching a browser event cannot reach stores belonging to a previous test.
beforeEach(() => {
  const listen = vi.spyOn(window, 'addEventListener')
  localStorage.clear()
  server = [row('a')]
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).startsWith('https://files/')
    ? new Response('glTF')
    : new Response(JSON.stringify(String(url).endsWith('/user-models') ? server : {}), { status: 200, headers: { 'Content-Type': 'application/json' } }))))
  return () => {
    for (const [type, fn, options] of listen.mock.calls) {
      if (type === 'storage') window.removeEventListener(type, fn, options)
    }
    listen.mockRestore()
  }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('a part that is on this device only', () => {
  it('is on the shelf still after the other tab was come back to, nothing new on the server, and edited there', async () => {
    const a = await openStudio()
    const b = await openStudio()
    act(() => a.now().addUserFurniture(part))
    a.close()
    await b.comeBack()
    expect(b.ids()).toEqual(['a', 'part'])
    act(() => b.now().setCeilingHeight(2850))
    b.close()
    const again = await openStudio()
    expect([again.ids(), again.now().ceilingHeight]).toEqual([['a', 'part'], 2850])
  })
})

describe('a made piece emptied in the one tab and filled again', () => {
  /** What `a` saw: the piece empty. Then it is filled again on /mebel. */
  async function emptiedThere() {
    server = [made()]
    const a = await openStudio()
    const b = await openStudio()
    server = [made({ is_empty: true, url: '', version: 2 })]
    await a.comeBack()
    expect([shelf(), kept().emptyMade]).toEqual([[], ['m']])
    a.close()
    return b
  }

  it('is on the device again once the other, which never saw it empty, has its new file', async () => {
    const b = await emptiedThere()
    server = [made({ version: 3 })]
    await b.comeBack()
    expect([shelf(), kept().emptyMade, kept().userFurniture[0].version]).toEqual([['m'], [], 3])
    act(() => b.now().setCeilingHeight(2850))
    expect([shelf(), kept().emptyMade]).toEqual([['m'], []])
  })

  it('and once a tab opened before there was any such piece hears of it', async () => {
    server = []
    const b = await openStudio()
    ;(await emptiedThere()).close()
    server = [made({ version: 3 })]
    await b.comeBack()
    expect([shelf(), kept().emptyMade]).toEqual([['m'], []])
  })

  it('drops an old copy on the storage event even if its own request has already finished', async () => {
    const b = await emptiedThere()
    expect(b.ids()).toEqual(['m'])
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: localStorage.getItem(KEY) })) })
    expect([b.ids(), b.now().emptyVersions]).toEqual([[], { m: 2 }])
    expect(kept().emptyVersions).toEqual({ m: 2 })
  })

  it('rejects an old reply even in a tab opened before the first upload', async () => {
    server = []
    const b = await openStudio()
    ;(await emptiedThere()).close()
    server = [made()]
    await b.comeBack()
    expect([b.ids(), shelf(), kept().emptyVersions]).toEqual([[], [], { m: 2 }])
    server = [made({ version: 3 })]
    await b.comeBack()
    server = [made({ version: 2, is_empty: true, url: '' })]
    await b.comeBack()
    expect([b.ids(), kept().userFurniture[0]?.version, kept().emptyVersions]).toEqual([['m'], 3, undefined])
  })

  it('but stays empty while the other goes on with the old one', async () => {
    const b = await emptiedThere()
    act(() => b.now().setCeilingHeight(2850))
    expect([shelf(), kept().emptyMade, kept().ceilingHeight]).toEqual([[], ['m'], 2850])
  })
})
