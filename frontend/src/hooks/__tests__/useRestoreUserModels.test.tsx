/**
 * The shelf of the user's own models follows the server's list: read when the studio opens and when
 * the person comes back to it, merged into the shelf as it is at that moment, and never anyone else's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { UserModelOut } from '@/lib/api'
import { queryClient } from '@/lib/queryClient'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { useRoomStore, type UserFurnitureEntry } from '@/store/roomStore'

const db = vi.hoisted(() => ({ files: new Map<string, ArrayBuffer>(), read: Promise.resolve(), broken: false }))
vi.mock('@/lib/modelDb', () => ({
  getModelFromDb: vi.fn(async (id: string) => {
    if (db.broken) throw new Error('no IndexedDB')
    const file = db.files.get(id); await db.read; return file
  }),
  saveModelToDb: vi.fn(async (id: string, data: ArrayBuffer) => { db.files.set(id, data) }),
  deleteModelFromDb: vi.fn(async (id: string) => { db.files.delete(id) }),
  arrayBufferToBlobUrl: (b: ArrayBuffer) => `blob:${new TextDecoder().decode(b)}`,
}))

const toast = vi.hoisted(() => vi.fn())
vi.mock('@/components/ui/Toast', async (orig) => ({ ...(await orig<object>()), showToast: toast }))

import { deleteUserModel } from '@/lib/api'
import { useRestoreUserModels } from '../useRestoreUserModels'

const row = (id: string, over: Partial<UserModelOut> = {}): UserModelOut => ({
  id, name: `Model ${id}`, category: null, placement: null, price_uzs: null, scale: 1,
  size_w_m: 1, size_d_m: 1, size_h_m: 1, has_textures: false, url: `https://files/${id}.glb`,
  thumbnail_url: null, content_type: 'model/gltf-binary', size_bytes: 10, created_at: '2027-01-01T00:00:00Z', ...over,
})
const made = (id: string, over: Partial<UserModelOut> = {}) => row(id, { mebel_part: 'floor', mebel_project_id: 'p1', version: 1, ...over })
const local = (id: string, over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry => ({
  id, name: `Local ${id}`, emoji: '📦', blobId: id, modelPath: `blob:${id}`, scale: 1,
  sizeM: { w: 1, d: 1, h: 1 }, hasTextures: false, ...over,
})

/** The signed-in account's rows on the server, and what the list answers with instead (a failure). */
let server: Record<string, UserModelOut[]>
let listAnswer: (() => Promise<Response>) | null
let listRequests: number
let files: (url: string) => Response | Promise<Response>

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const signIn = (id: string) => act(() => useAuthStore.setState({ user: { id } as AuthUser, isAuthenticated: true }))
const shelf = () => useRoomStore.getState().userFurniture
const ids = () => shelf().map((e) => e.id)
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
const mount = () => renderHook(() => useRestoreUserModels(), { wrapper })
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })
const focus = async () => { act(() => { window.dispatchEvent(new Event('focus')) }); await settle() }

beforeEach(() => {
  toast.mockClear()
  localStorage.clear()
  db.files.clear()
  db.read = Promise.resolve()
  db.broken = false
  queryClient.clear()
  queryClient.setDefaultOptions({ queries: { staleTime: 300_000, retry: false } })
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ furniture: [], isDirty: false })
  useRoomStore.temporal.getState().clear()
  useAuthStore.setState({ user: null, isAuthenticated: false })
  server = {}
  listAnswer = null
  listRequests = 0
  files = (url) => new Response(`glTF ${url}`)
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('https://files/')) return files(url)
    if (!url.endsWith('/user-models')) return init?.method === 'DELETE' ? new Response(null, { status: 204 }) : json(200, {})
    listRequests += 1
    return listAnswer ? listAnswer() : json(200, server[useAuthStore.getState().user?.id ?? ''] ?? [])
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('when the list is read', () => {
  it('not for someone who is not signed in', async () => {
    useRoomStore.setState({ userFurniture: [local('a')] })
    mount()
    await settle()
    await focus()
    expect(listRequests).toBe(0)
    expect(ids()).toEqual(['a'])
  })

  it('once for the two places the hook is mounted in, with one entry a row', async () => {
    server.u1 = [row('a'), row('b')]
    signIn('u1')
    mount()
    mount()
    await settle()
    expect(listRequests).toBe(1)
    expect(ids()).toEqual(['a', 'b'])
  })

  it.each(['focus', 'visibilitychange'])('again on %s, and what was added elsewhere is here', async (event) => {
    server.u1 = [row('a')]
    signIn('u1')
    mount()
    mount()
    await settle()
    server.u1 = [row('new'), row('a')]
    act(() => { window.dispatchEvent(new Event(event)) })
    await settle()
    expect(listRequests).toBe(2)
    expect(ids()).toEqual(['a', 'new'])
  })

  it('one request when the browser says both', async () => {
    signIn('u1')
    mount()
    await settle()
    act(() => { window.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')) })
    await settle()
    expect(listRequests).toBe(2)
  })

  it('again when the studio is opened again', async () => {
    signIn('u1')
    const first = mount()
    await settle()
    first.unmount()
    server.u1 = [row('new')]
    mount()
    await settle()
    expect(ids()).toEqual(['new'])
  })

  it('a request that fails changes nothing', async () => {
    useRoomStore.setState({ userFurniture: [local('a'), local('b', { serverId: 'b' })], emptyMade: ['m'], shelfOwner: 'u1' })
    const before = shelf()
    listAnswer = async () => json(500, { detail: 'no' })
    signIn('u1')
    mount()
    await settle()
    expect(listRequests).toBeGreaterThan(0)
    expect(shelf()).toBe(before)
    expect(useRoomStore.getState().emptyMade).toEqual(['m'])
  })
})

describe('the answer meets the shelf as it is now', () => {
  /** The list is asked for, and answered only when told. */
  function held() {
    let answer = (_: Response) => {}
    listAnswer = () => new Promise<Response>((r) => { answer = r })
    return (rows: UserModelOut[]) => act(async () => { answer(json(200, rows)); await new Promise((r) => setTimeout(r, 20)) })
  }

  it('a model added while the request was out survives', async () => {
    const answer = held()
    signIn('u1')
    mount()
    mount()
    await settle()
    act(() => useRoomStore.getState().addUserFurniture(local('part')))
    await answer([row('a')])
    expect(ids()).toEqual(['part', 'a'])
  })

  it('a model deleted while the request was out does not come back', async () => {
    useRoomStore.setState({ userFurniture: [local('x1', { serverId: 'x1' })], shelfOwner: 'u1' })
    const answer = held()
    signIn('u1')
    mount()
    await settle()
    act(() => { void deleteUserModel('x1'); useRoomStore.getState().removeUserFurniture('x1') })
    await answer([row('x1'), row('a')])
    expect(ids()).toEqual(['a'])
  })

  it('a model deleted after the answer does not come back with the next room', async () => {
    server.u1 = [row('x2'), row('a')]
    signIn('u1')
    mount()
    await settle()
    act(() => { void deleteUserModel('x2'); useRoomStore.getState().removeUserFurniture('x2') })
    // StudioPage, another room: everything goes, then the shelf alone is put back.
    act(() => { const { userFurniture } = useRoomStore.getState(); useRoomStore.getState().resetRoom(); useRoomStore.setState({ userFurniture }) })
    await settle()
    expect(ids()).toEqual(['a'])
  })

  it('a room switch loses neither the owner nor the empty pieces', async () => {
    server.u1 = [made('m', { is_empty: true, url: '' }), row('a')]
    signIn('u1')
    mount()
    await settle()
    act(() => { const { userFurniture } = useRoomStore.getState(); useRoomStore.getState().resetRoom(); useRoomStore.setState({ userFurniture }) })
    expect(useRoomStore.getState()).toMatchObject({ emptyMade: ['m'], shelfOwner: 'u1' })
    expect(ids()).toEqual(['a'])
  })

  it('is no edit of the room: nothing to undo, nothing to save, the pieces placed as they were', async () => {
    const placed = [{ id: 'f1', furniture_id: 'm', x: 1, y: 2, rotation: 0 }]
    useRoomStore.setState({ furniture: placed })
    server.u1 = [made('m', { is_empty: true, url: '' }), row('a')]
    signIn('u1')
    mount()
    await settle()
    expect(useRoomStore.getState().emptyMade).toEqual(['m'])
    expect(useRoomStore.getState().furniture).toBe(placed)
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(useRoomStore.temporal.getState().pastStates).toEqual([])
  })
})

describe('another tab of this browser, which keeps its work in the same place', () => {
  const KEY = 'andoza-ai-room-draft'
  const kept = () => JSON.parse(localStorage.getItem(KEY)!).state
  /** There a part is taken off a model, and a new room is half filled in. */
  const workThere = () => {
    const there = JSON.parse(localStorage.getItem(KEY)!)
    there.state = { ...there.state, draftId: 'd9', wizardStep: 3, userFurniture: [...there.state.userFurniture, local('part', { modelPath: '' })] }
    localStorage.setItem(KEY, JSON.stringify(there))
  }
  const workIsKept = (shelf: string[]) => {
    expect(kept().userFurniture.map((e: UserFurnitureEntry) => e.id)).toEqual(shelf)
    expect([kept().draftId, kept().wizardStep]).toEqual(['d9', 3])
  }

  it('is not written over by a return that brings nothing new', async () => {
    server.u1 = [row('a'), made('m', { is_empty: true, url: '' })]
    signIn('u1')
    mount()
    mount()
    await settle()
    workThere()
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    await focus()
    act(() => { window.dispatchEvent(new Event('visibilitychange')) })
    await settle()
    expect(listRequests).toBe(3)
    expect(writes.mock.calls.filter(([key]) => key === KEY)).toEqual([])
    writes.mockRestore()
    workIsKept(['a', 'part'])
  })

  it('nor by the file of a model that only now could be had', async () => {
    server.u1 = [row('a')]
    files = () => Promise.reject(new TypeError('Failed to fetch'))
    signIn('u1')
    mount()
    await settle()
    workThere()
    files = (url) => new Response(`glTF ${url}`)
    await focus()
    expect(shelf()[0].modelPath).toBe('blob:glTF https://files/a.glb')
    workIsKept(['a', 'part'])
  })

  it('nor by a return that does: what is new here is added to what was done there', async () => {
    server.u1 = [row('a')]
    signIn('u1')
    mount()
    mount()
    await settle()
    workThere()
    server.u1 = [made('m', { name: 'Shkaf' }), row('a')]
    await focus()
    workIsKept(['a', 'part', 'm'])
    expect(ids()).toEqual(['a', 'part', 'm']) // and the part is on the shelf here too
  })

  it('nor by a new version of a made piece', async () => {
    files = (url) => new Response(`glTF ${url}`)
    server.u1 = [made('m', { url: 'https://files/m-1.glb' })]
    signIn('u1')
    mount()
    mount()
    await settle()
    workThere()
    server.u1 = [made('m', { version: 2, size_w_m: 2, url: 'https://files/m-2.glb' })]
    await focus()
    workIsKept(['m', 'part'])
    expect(kept().userFurniture[0]).toMatchObject({ version: 2, blobId: 'm:v2', sizeM: { w: 2 } })
  })

  it('what is done here after that is kept all the same', async () => {
    server.u1 = [row('a')]
    signIn('u1')
    mount()
    await settle()
    workThere()
    act(() => useRoomStore.getState().setName('Zal'))
    expect(kept().name).toBe('Zal')
  })
})

describe('whose shelf it is', () => {
  const theirs = () => useRoomStore.setState({
    userFurniture: [local('x', { name: 'Birovniki' }), local('y', { serverId: 'y', mebelPart: 'floor', version: 1 })],
    emptyMade: ['theirs'], shelfOwner: 'u1',
  })

  it("another person's goes at once, even when the list never answers", async () => {
    theirs()
    listAnswer = () => new Promise<Response>(() => {})
    signIn('u2')
    mount()
    expect(useRoomStore.getState()).toMatchObject({ userFurniture: [], emptyMade: [], shelfOwner: 'u2' })
  })

  it("and the new person's own are there, one of them emptied on the first person's shelf too", async () => {
    theirs()
    server.u2 = [made('theirs'), row('b')]
    signIn('u2')
    mount()
    await settle()
    expect(ids()).toEqual(['theirs', 'b'])
    expect(useRoomStore.getState().emptyMade).toEqual([])
  })

  it('people who take turns on one page see their own each time', async () => {
    server = { u1: [row('a')], u2: [row('b')] }
    signIn('u1')
    mount()
    await settle()
    signIn('u2')
    await settle()
    expect(ids()).toEqual(['b'])
    signIn('u1')
    await settle()
    expect(ids()).toEqual(['a'])
  })

  it('a guest who signs up keeps theirs: the account is the same one', async () => {
    useAuthStore.setState({ user: { id: 'g1', is_guest: true } as AuthUser, isAuthenticated: true })
    mount()
    await settle()
    act(() => useRoomStore.getState().addUserFurniture(local('part')))
    act(() => useAuthStore.setState({ user: { id: 'g1', is_guest: false } as AuthUser }))
    await settle()
    expect(ids()).toEqual(['part'])
  })

  it('a shelf from before the owner was written down is the signed-in person\'s', async () => {
    useRoomStore.setState({ userFurniture: [local('a')], shelfOwner: null })
    signIn('u1')
    mount()
    await settle()
    expect(ids()).toEqual(['a'])
    expect(useRoomStore.getState().shelfOwner).toBe('u1')
  })

  it('both are kept over a reload', async () => {
    server.u1 = [made('m', { is_empty: true, url: '' })]
    signIn('u1')
    mount()
    await settle()
    const saved = JSON.parse(localStorage.getItem('andoza-ai-room-draft') ?? '{}')
    expect(saved.state).toMatchObject({ emptyMade: ['m'], shelfOwner: 'u1' })
  })
})

describe('the files', () => {
  it('come from the device, or else from the server, and are kept', async () => {
    db.files.set('a', new TextEncoder().encode('on the device').buffer)
    server.u1 = [row('a'), row('b')]
    signIn('u1')
    mount()
    await waitFor(() => expect(shelf().map((e) => e.modelPath)).toEqual(['blob:on the device', 'blob:glTF https://files/b.glb']))
    expect(db.files.has('b')).toBe(true)
  })
})

describe('a file that cannot be had', () => {
  it('on the device (no IndexedDB, as in a private window) comes from the server', async () => {
    db.broken = true
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    useRoomStore.setState({ userFurniture: [local('part', { modelPath: '' })], shelfOwner: 'u1' }) // no server copy: stays as it is
    server.u1 = [row('a')]
    signIn('u1')
    mount()
    await settle()
    await settle()
    process.off('unhandledRejection', unhandled)
    expect(shelf().map((e) => e.modelPath)).toEqual(['', 'blob:glTF https://files/a.glb'])
    expect(unhandled).not.toHaveBeenCalled()
  })

  it.each([['made', made('a')], ['imported', row('a')]])('a page that is no model (a Wi-Fi login) is not taken for it: %s', async (_kind, its) => {
    server.u1 = [its]
    files = () => new Response('<!doctype html>login')
    signIn('u1')
    mount()
    await settle()
    expect(shelf()[0].modelPath).toBe('')
    expect([...db.files]).toEqual([])
    files = (url) => new Response(`glTF ${url}`)
    await focus()
    expect(shelf()[0].modelPath).toBe('blob:glTF https://files/a.glb')
  })

  it.each([['made', made('a'), 30_000], ['imported', row('a'), 600_000]])('a request that never ends is given up, and made again on the next return: %s', async (_kind, its, ms) => {
    vi.useFakeTimers()
    const pass = (t: number) => act(async () => { await vi.advanceTimersByTimeAsync(t) })
    const asked = () => vi.mocked(fetch).mock.calls.filter(([u]) => String(u).startsWith('https://files/')).length
    const back = async () => { act(() => { window.dispatchEvent(new Event('focus')) }); await pass(20) }
    try {
      server.u1 = [its]
      files = () => new Promise(() => {})
      signIn('u1')
      mount()
      await pass(20) // the list is here, and the file is asked for
      await pass(ms - 1000)
      await back()
      expect(asked()).toBe(1) // still waited for
      files = (url) => new Response(`glTF ${url}`)
      await pass(1000)
      await back()
      expect(asked()).toBe(2)
      expect(shelf()[0].modelPath).toBe('blob:glTF https://files/a.glb')
    } finally { vi.useRealTimers() }
  })
})

describe('a made piece changed on /mebel', () => {
  const V1 = made('m', { version: 1, size_w_m: 1, url: 'https://files/m-1.glb' })
  const V2 = made('m', { version: 2, size_w_m: 2, url: 'https://files/m-2.glb' })
  const piece = () => { const e = shelf().find((x) => x.id === 'm'); return e && [e.version, e.sizeM.w, e.modelPath] }
  const first = [1, 1, 'blob:glTF https://files/m-1.glb'], second = [2, 2, 'blob:glTF https://files/m-2.glb']
  beforeEach(() => {
    files = (url) => new Response(`glTF ${url}`)
    vi.stubGlobal('URL', Object.assign(URL, { revokeObjectURL: () => {} }))
    server.u1 = [V1]
    signIn('u1')
  })

  it('is here in its new version when the person comes back, without a reload', async () => {
    mount()
    mount()
    await waitFor(() => expect(piece()).toEqual(first))
    server.u1 = [V2]
    await focus()
    expect(piece()).toEqual(second)
    expect(vi.mocked(fetch).mock.calls.filter(([u]) => String(u).includes('m-2'))).toHaveLength(1)
  })

  it('of another size, and standing in the open room: the user is told, once', async () => {
    useRoomStore.setState({ furniture: [{ id: 'p', furniture_id: 'm', x: 0, y: 0, rotation: 0 }] })
    server.u = [made('m')]
    signIn('u')
    mount(); mount()
    await settle()
    server.u = [made('m', { version: 2 })]
    await focus()
    expect(toast).not.toHaveBeenCalled()
    server.u = [made('m', { version: 3, size_w_m: 2 })]
    await focus()
    expect(shelf()[0].sizeM.w).toBe(2)
    expect(toast.mock.calls.map(([t]) => t.title)).toEqual(["Mebel o'lchami o'zgardi, joyini tekshiring"])
  })

  it('stays as it was while its new file cannot be had, and is asked for again each time', async () => {
    mount()
    await waitFor(() => expect(piece()).toEqual(first))
    server.u1 = [V2]
    files = () => new Response('no', { status: 404 })
    await focus()
    expect(piece()).toEqual(first)
    files = (url) => new Response(`glTF ${url}`)
    await focus() // the list answers the very same as last time
    expect(piece()).toEqual(second)
  })

  it('is not put back by the old file, read from the device later than the new one came', async () => {
    db.files.set('m:v1', new TextEncoder().encode('old bytes').buffer)
    let read = () => {}
    db.read = new Promise<void>((r) => { read = r })
    useRoomStore.setState({ userFurniture: [local('m', { serverId: 'm', blobId: 'm:v1', modelPath: '', mebelPart: 'floor', version: 1 })], shelfOwner: 'u1' })
    server.u1 = [V2]
    mount()
    await waitFor(() => expect(piece()).toEqual(second))
    read()
    await settle()
    expect(piece()).toEqual(second)
  })

  it('whose first file could not be had is asked for again when the person comes back', async () => {
    files = () => Promise.reject(new TypeError('Failed to fetch'))
    mount()
    await settle()
    expect(piece()).toEqual([1, 1, ''])
    files = (url) => new Response(`glTF ${url}`)
    await focus()
    expect(piece()).toEqual(first)
  })
})
