/**
 * A made piece changed on /mebel: its new file, size, name and price take the place of the old ones in one
 * step, and nothing changes while the file is on its way or when it cannot be had.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserModelOut } from '@/lib/api'
import { useRoomStore, type UserFurnitureEntry } from '@/store/roomStore'

const db = vi.hoisted(() => ({ files: new Map<string, string>(), order: [] as string[], full: false }))
const text = (b: ArrayBuffer) => new TextDecoder().decode(b)
vi.mock('@/lib/modelDb', () => ({
  saveModelToDb: vi.fn(async (id: string, data: ArrayBuffer) => {
    if (db.full) throw new Error('QuotaExceededError')
    db.files.set(id, text(data)); db.order.push(`save ${id}`)
  }),
  deleteModelFromDb: vi.fn(async (id: string) => { db.files.delete(id); db.order.push(`delete ${id}`) }),
  arrayBufferToBlobUrl: (b: ArrayBuffer) => `blob:${text(b)}`,
}))

import { saveModelToDb } from '@/lib/modelDb'
import { refreshMade } from '../refreshMade'

const row = (version: number, over: Partial<UserModelOut> = {}): UserModelOut => ({
  id: 'm', name: `Oshxona ${version}`, category: 'shkaf', placement: 'pol', price_uzs: version * 1000, scale: 1,
  size_w_m: version, size_d_m: 0.56, size_h_m: 0.72, has_textures: false, url: `https://x/m-${version}.glb`,
  thumbnail_url: `https://x/m-${version}.jpg`, content_type: 'model/gltf-binary', size_bytes: 10, created_at: '',
  mebel_project_id: 'p1', mebel_part: 'floor', version, is_empty: false, price_incomplete: false, has_base: true, ...over,
})
const OLD: UserFurnitureEntry = {
  id: 'm', name: 'Oshxona 1', emoji: '📦', blobId: 'm:v1', modelPath: 'blob:glTF 1', serverId: 'm', remoteUrl: 'https://x/m-1.glb',
  thumbnailUrl: 'https://x/m-1.jpg', scale: 1, sizeM: { w: 1, d: 0.56, h: 0.72 }, hasTextures: false, category: 'shkaf', placement: 'pol',
  priceUzs: 1000, version: 1, mebelPart: 'floor', mebelProjectId: 'p1', priceIncomplete: false, hasBase: true,
}
const asVersion = (n: number): UserFurnitureEntry => ({
  ...OLD, name: `Oshxona ${n}`, blobId: `m:v${n}`, modelPath: `blob:glTF ${n}`, remoteUrl: `https://x/m-${n}.glb`,
  thumbnailUrl: `https://x/m-${n}.jpg`, sizeM: { w: n, d: 0.56, h: 0.72 }, priceUzs: n * 1000, version: n,
})
const OTHER: UserFurnitureEntry = { ...OLD, id: 'o', serverId: 'o', name: 'Boshqa', mebelPart: undefined, blobId: 'o' }

const shelf = () => useRoomStore.getState().userFurniture
/** The file server: what each address answers, and when. */
let answer: (url: string) => Response | Promise<Response>
const glb = (url: string) => new Response(`glTF ${/-(\d+)\.glb$/.exec(url)?.[1]}`)
const gate = () => { let open = () => {}; const p = new Promise<void>((r) => { open = r }); return { p, open } }
const revoke = vi.fn()
const fetched = () => vi.mocked(fetch).mock.calls.map(([u]) => String(u))

beforeEach(() => {
  vi.useFakeTimers()
  db.files = new Map([['m:v1', 'glTF 1']])
  db.order = []
  db.full = false
  answer = glb
  revoke.mockClear()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => answer(String(url))))
  vi.stubGlobal('URL', Object.assign(URL, { revokeObjectURL: revoke }))
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ userFurniture: [OTHER, OLD], isDirty: false })
  useRoomStore.temporal.getState().clear()
})
afterEach(() => { vi.runAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('a new version', () => {
  it('takes the place of the old one whole, and the old file goes', async () => {
    await refreshMade([row(2)])
    expect(shelf()).toEqual([OTHER, asVersion(2)])
    expect(shelf()[0]).toBe(OTHER)
    expect([...db.files]).toEqual([['m:v2', 'glTF 2']])
    expect(db.order).toEqual(['save m:v2', 'delete m:v1'])
  })

  it('is never seen in part: every state of the store has one version\'s size, file, name and price', async () => {
    const seen: UserFurnitureEntry[] = []
    const stop = useRoomStore.subscribe((s) => { seen.push(s.userFurniture.find((e) => e.id === 'm')!) })
    await refreshMade([row(2)])
    stop()
    expect(seen.length).toBeGreaterThan(0)
    for (const e of seen) expect([OLD, asVersion(2)]).toContainEqual(e)
    expect(seen.at(-1)).toEqual(asVersion(2))
  })

  it('leaves the old file readable for a moment: the scene may still be reading it', async () => {
    await refreshMade([row(2)])
    expect(revoke).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revoke.mock.calls).toEqual([['blob:glTF 1']])
  })

  it('tells which pieces changed their size, by more than a millimetre', async () => {
    expect(await refreshMade([row(2)])).toEqual(['m'])
    useRoomStore.setState({ userFurniture: [OLD] })
    expect(await refreshMade([row(3, { size_w_m: 1.0008 })])).toEqual([])
    useRoomStore.setState({ userFurniture: [OLD] })
    expect(await refreshMade([row(4, { size_w_m: 1, size_h_m: 0.722 })])).toEqual(['m'])
  })

  it('makes a made piece of one an older app kept as an ordinary model', async () => {
    const { version: _v, mebelPart: _p, mebelProjectId: _i, priceIncomplete: _n, hasBase: _b, ...plain } = OLD
    useRoomStore.setState({ userFurniture: [{ ...plain, blobId: 'm' }] })
    expect(await refreshMade([row(1)])).toEqual([])
    expect(shelf()).toEqual([asVersion(1)])
  })

  it('changes no placed piece, and is no edit of the room', async () => {
    const furniture = [{ id: 'f1', furniture_id: 'm', x: 10, y: 20, rotation: 1, hiddenParts: ['2'], colorOverrides: { '0': '#fff' } }]
    useRoomStore.setState({ furniture })
    useRoomStore.temporal.getState().clear()
    await refreshMade([row(2)])
    expect(useRoomStore.getState().furniture).toBe(furniture)
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(useRoomStore.temporal.getState().pastStates).toEqual([])
  })

  it('stays when the room\'s own last edit is undone', async () => {
    useRoomStore.setState({ furniture: [{ id: 'f1', furniture_id: 'm', x: 10, y: 20, rotation: 0 }] })
    useRoomStore.temporal.getState().clear()
    vi.advanceTimersByTime(1000)
    useRoomStore.getState().moveFurniture('f1', 500, 600, 0)
    await refreshMade([row(2)])
    useRoomStore.temporal.getState().undo()
    expect(useRoomStore.getState().furniture[0]).toMatchObject({ x: 10, y: 20 })
    expect(shelf()[1]).toEqual(asVersion(2))
  })

  it('is used even when the device has no room to keep it', async () => {
    db.full = true
    await refreshMade([row(2)])
    expect(shelf()[1]).toEqual(asVersion(2))
  })
})

describe('the old one stays as it was, and the next ask tries again', () => {
  it.each<[string, () => Response | Promise<Response>]>([
    ['offline', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the file is not there', () => new Response('no', { status: 404 })],
    ['a page that is no model comes instead (a Wi-Fi login)', () => new Response('<!doctype html>')],
    ['the answer breaks off', () => new Response(new ReadableStream({ start: (c) => c.error(new Error('cut')) }))],
  ])('%s', async (_what, fails) => {
    answer = fails
    const before = useRoomStore.getState()
    expect(await refreshMade([row(2)])).toEqual([])
    expect(useRoomStore.getState()).toBe(before)
    expect([...db.files]).toEqual([['m:v1', 'glTF 1']])
    answer = glb
    expect(await refreshMade([row(2)])).toEqual(['m'])
    expect(shelf()[1]).toEqual(asVersion(2))
  })

  it('a request that never ends is given up in half a minute', async () => {
    answer = () => new Promise(() => {})
    const asked = refreshMade([row(2)])
    await vi.advanceTimersByTimeAsync(29_000)
    void refreshMade([row(2)])
    expect(fetched()).toHaveLength(1) // the one under way is waited for
    await vi.advanceTimersByTimeAsync(1000)
    expect(await asked).toEqual([])
    expect(shelf()[1]).toBe(OLD)
    answer = glb
    expect(await refreshMade([row(2)])).toEqual(['m'])
    expect(shelf()[1]).toEqual(asVersion(2))
  })

  it('and one that fails does not hold up another', async () => {
    useRoomStore.setState({ userFurniture: [{ ...OLD, id: 'n', serverId: 'n', blobId: 'n:v1' }, OLD] })
    answer = (url) => (url.includes('/n-') ? new Response('no', { status: 404 }) : glb(url))
    await refreshMade([row(2, { id: 'n', url: 'https://x/n-2.glb' }), row(2)])
    expect(shelf().map((e) => e.version)).toEqual([1, 2])
  })
})

describe('asked for more than once', () => {
  it('the same version at once is fetched once', async () => {
    await Promise.all([refreshMade([row(2)]), refreshMade([row(2)])])
    expect(fetched()).toEqual(['https://x/m-2.glb'])
    expect(shelf()[1]).toEqual(asVersion(2))
  })

  it('a version that comes after a later one is in place is dropped, its file too', async () => {
    const slow = gate()
    answer = async (url) => { if (url.includes('-3')) await slow.p; return glb(url) }
    const third = refreshMade([row(3)])
    await refreshMade([row(4)])
    slow.open()
    expect(await third).toEqual([])
    expect(shelf()[1]).toEqual(asVersion(4))
    expect([...db.files.keys()]).toEqual(['m:v4'])
  })

  it('and so is one whose file was still being saved then', async () => {
    const slow = gate()
    vi.mocked(saveModelToDb).mockImplementationOnce(async (id, data) => { await slow.p; db.files.set(id, text(data)) })
    const third = refreshMade([row(3)])
    await vi.waitFor(() => expect(saveModelToDb).toHaveBeenCalledWith('m:v3', expect.anything()))
    await refreshMade([row(4)])
    slow.open()
    expect(await third).toEqual([])
    expect(shelf()[1]).toEqual(asVersion(4))
    expect([...db.files.keys()]).toEqual(['m:v4'])
  })

  it('a piece taken off the shelf meanwhile does not come back', async () => {
    const slow = gate()
    answer = async (url) => { await slow.p; return glb(url) }
    const asked = refreshMade([row(2)])
    useRoomStore.getState().setShelf({ userFurniture: [OTHER], emptyMade: ['m'], shelfOwner: 'u1' })
    slow.open()
    expect(await asked).toEqual([])
    expect(shelf()).toEqual([OTHER])
    expect(db.files.has('m:v2')).toBe(false)
  })

  it('a version the shelf has already is not fetched', async () => {
    expect(await refreshMade([row(1)])).toEqual([])
    expect(fetched()).toEqual([])
  })
})
