/**
 * A piece made on /mebel that does not fit: it is not made smaller, so the user is told, and sent to the page where
 * its size is. Once when it changed under them, once in each room it no longer fits.
 */
import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toast = vi.hoisted(() => vi.fn())
vi.mock('@/components/ui/Toast', async (orig) => ({ ...(await orig<object>()), showToast: toast }))

import i18n from '@/i18n'
import { FurnitureFitWarnings } from '@/components/studio/design-panel/FurnitureFitWarnings'
import { useRoomStore, type PlacedFurniture, type RoomGeometry, type UserFurnitureEntry } from '@/store/roomStore'

const geometry = { walls: [4000, 3000, 4000, 3000].map((length, i) => ({ id: 'ABCD'[i], length, elements: [] })) } as unknown as RoomGeometry
const made = (id: string, over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry => ({
  id, serverId: id, name: id, emoji: '', blobId: `${id}:v1`, modelPath: 'blob:x', scale: 1, hasTextures: false, mebelPart: 'floor', version: 1,
  category: 'shkaf', placement: 'pol', sizeM: { w: 1.8, d: 0.56, h: 0.72 }, ...over,
})
const TALL = { sizeM: { w: 1.8, d: 0.56, h: 2.6 } }
const LONG = { sizeM: { w: 4.4, d: 0.56, h: 0.72 } }
const copy = (id: string, over: Partial<PlacedFurniture> = {}): PlacedFurniture => ({ id: `p-${id}`, furniture_id: id, name: id, x: 0, y: -1180, rotation: 0, ...over })
const open = (roomId: string | null, furniture: PlacedFurniture[], userFurniture = useRoomStore.getState().userFurniture) =>
  useRoomStore.setState({ roomId, furniture, userFurniture, geometry, ceilingHeight: 2400 } as never)
const later = () => act(async () => { await new Promise((r) => setTimeout(r, 5)) })
const said = () => toast.mock.calls.map(([t]) => [t.title, ...(t.description ? [t.description] : [])].join(': '))

beforeEach(() => {
  toast.mockClear()
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ userFurniture: [], emptyMade: [], catalogFurniture: [], washers: [], towelRails: [], electricals: [], lights: [], furniture: [] } as never)
})
afterEach(cleanup)

describe('the lines in the panel', () => {
  const lines = () => { cleanup(); render(<FurnitureFitWarnings />); return screen.queryAllByRole('alert').map((p) => p.textContent) }
  it('both, of one that is through a wall and too tall', () => {
    open('r', [copy('Javon')], [made('Javon', { sizeM: { w: 4.4, d: 0.56, h: 2.6 } })])
    expect(lines()).toEqual([
      "Javon xonaga sig'maydi: devordan chiqib turibdi. Suring, buring yoki o'lchamini mebel sahifasida o'zgartiring.",
      "Javon: balandligi shiftdan katta. O'lchamini mebel sahifasida o'zgartiring.",
    ])
  })
  it('as high as the room: it touches the ceiling', () => {
    open('r', [copy('Javon')], [made('Javon', { sizeM: { w: 1.8, d: 0.56, h: 2.4 } })])
    expect(lines()).toEqual(['Javon shiftga tegib turadi. Balandligini mebel sahifasida kamaytiring.'])
  })
  it('a wall row under the ceiling is where it is hung, and is not spoken of', () => {
    open('r', [copy('Javon', { wallId: 'A', elevationMm: 1700, y: -1320 })], [made('Javon', { mebelPart: 'wall', placement: 'devor', sizeM: { w: 1.8, d: 0.32, h: 0.7 } })])
    expect(lines()).toEqual([])
  })
  it('an upload is told to shrink, and never that it is too tall', () => {
    open('r', [copy('Javon')], [made('Javon', { mebelPart: undefined, sizeM: { w: 4.4, d: 0.56, h: 2.6 } })])
    expect(lines()).toEqual(["Javon xonaga sig'maydi: devordan chiqib turibdi. Suring, buring yoki kichraytiring."])
  })
})

/** Each test a fresh session: what was told is remembered as long as the app is open. */
async function session() {
  vi.resetModules()
  const notice = await import('../useMadeSizeNotice')
  const { useRoomStore: store } = await import('@/store/roomStore')
  const set = (roomId: string | null, furniture: PlacedFurniture[], userFurniture = store.getState().userFurniture, over = {}) =>
    act(() => store.setState({ roomId, furniture, userFurniture, geometry, ceilingHeight: 2400, emptyMade: [], catalogFurniture: [], ...over } as never))
  return { ...notice, set, mount: () => { renderHook(() => notice.useMadeSizeNotice()); renderHook(() => notice.useMadeSizeNotice()) } }
}

describe('made pieces that changed their size', () => {
  const RESIZED = i18n.t('studio.furn.made_resized')
  it('one message, however many they are and however often it is asked', async () => {
    const { set, tellResized } = await session()
    set('r', [copy('a'), copy('b'), copy('a', { id: 'p2' })], [made('a'), made('b'), made('c')])
    tellResized(['a', 'b', 'c'])
    tellResized(['a', 'b', 'c'])
    expect(said()).toEqual([RESIZED])
  })
  it('none for one that is not in the open room, and again for its next version', async () => {
    const { set, tellResized } = await session()
    set('r', [copy('a')], [made('a', { blobId: 'a:v2' }), made('b')])
    tellResized(['b'])
    tellResized([])
    expect(said()).toEqual([])
    tellResized(['a'])
    set('r', [copy('a')], [made('a', { blobId: 'a:v3' })])
    tellResized(['a'])
    expect(said()).toEqual([RESIZED, RESIZED])
  })
})

describe('a room that is opened with a made piece it has no room for', () => {
  const UNFIT = i18n.t('studio.furn.made_unfit')
  const over = (name: string) => `${UNFIT}: ${i18n.t('studio.furn.fit_ceiling_over', { name })}`
  const out = (name: string) => i18n.t('studio.furn.fit_outside_made', { name })

  it('says so once in each room', async () => {
    const { set, mount } = await session()
    mount()
    set('r1', [copy('a')], [made('a', TALL), made('b', LONG)])
    await later()
    expect(said()).toEqual([over('a')])
    set('r2', [copy('b'), copy('a')])
    await later()
    expect(said()[1]).toBe(`${UNFIT}: ${out('b')} ${i18n.t('studio.furn.fit_ceiling_over', { name: 'a' })}`)
    set('r1', [copy('a')])
    await later()
    expect(said()).toHaveLength(2)
  })
  it('when its models come later than the room does', async () => {
    const { set, mount } = await session()
    mount()
    set('r1', [copy('a')], [])
    await later()
    expect(said()).toEqual([])
    set('r1', [copy('a')], [made('a', TALL)])
    await later()
    expect(said()).toEqual([over('a')])
  })
  it('not of one that grew while the room was open: that has its own message', async () => {
    const { set, mount } = await session()
    mount()
    set('r1', [copy('a')], [made('a')])
    await later()
    set('r1', [copy('a')], [made('a', TALL)])
    await later()
    expect(said()).toEqual([])
    set('r2', [copy('a')])
    await later()
    expect(said()).toEqual([over('a')])
  })
  it('nor of one that fits, one that only touches the ceiling, an upload, or before a room is there', async () => {
    const { set, mount } = await session()
    mount()
    const shelf = [made('a'), made('b', { sizeM: { w: 1.8, d: 0.56, h: 2.4 } }), made('c', { ...LONG, mebelPart: undefined }), made('d', TALL)]
    set('r1', [copy('a'), copy('b'), copy('c')], shelf)
    await later()
    set(null, [copy('d')])
    await later()
    expect(said()).toEqual([])
  })
})
