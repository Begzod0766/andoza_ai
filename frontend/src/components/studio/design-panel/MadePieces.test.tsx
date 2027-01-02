/**
 * «Yasaganlarim» in the Mebel panel: the pieces made on /mebel. They are placed and taken off here; their
 * name, size, price and look are the project's, so none of those can be changed on the card.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'
import { queryClient } from '@/lib/queryClient'
import { restoreModel } from '@/lib/restoreModel'
import { USER_MODELS_KEY } from '@/lib/userShelf'
import { useRoomStore, type UserFurnitureEntry } from '@/store/roomStore'
import { MebelSection } from './MebelSection'

vi.mock('@react-three/drei', () => ({ useGLTF: Object.assign(() => ({}), { preload: () => {}, clear: () => {} }) }))
const db = vi.hoisted(() => ({ deleteModelFromDb: vi.fn(async () => {}), getModelFromDb: vi.fn(async () => null), saveModelToDb: vi.fn(async () => {}) }))
vi.mock('@/lib/modelDb', () => ({ ...db, arrayBufferToBlobUrl: () => 'blob:x' }))

const own = (id: string, name: string, over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry =>
  ({ id, name, emoji: '📦', blobId: `${id}:v1`, serverId: id, modelPath: `blob:${id}`, scale: 1, sizeM: { w: 1.8, d: 0.56, h: 0.72 }, hasTextures: false, ...over })
const made = (id: string, name: string, over: Partial<UserFurnitureEntry> = {}) =>
  own(id, name, { mebelPart: 'floor', placement: 'pol', category: 'shkaf', priceUzs: 4_250_000, version: 1, ...over })

const initialRoom = useRoomStore.getState()
const sent: string[] = []
let answer: () => Response
beforeEach(() => {
  queryClient.clear()
  vi.clearAllMocks()
  sent.length = 0
  answer = () => new Response(null, { status: 204 })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') { sent.push(`${init.method} ${String(url).split('/').slice(-2).join('/')}`); return answer() }
    return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
  useRoomStore.setState(initialRoom, true)
  useRoomStore.setState({ shelfOwner: 'u1', catalogFurniture: [], furniture: [] })
})

const shelf = (...userFurniture: UserFurnitureEntry[]) => useRoomStore.setState({ userFurniture })
const open = () => render(
  <MemoryRouter><QueryClientProvider client={queryClient}><FeedbackProvider><MebelSection /></FeedbackProvider></QueryClientProvider></MemoryRouter>,
)
const chip = (name: string) => screen.queryByRole('button', { name })
const card = (name: string) => screen.getByText(name).closest('[data-made-piece]') as HTMLElement
/** Every chip is there, the ones behind «Boshqa toifalar» too. */
const allChips = () => { const more = chip('Boshqa toifalar'); if (more) fireEvent.click(more) }

describe('the group', () => {
  it('has a chip of its own that shows the made pieces alone', () => {
    shelf(made('m', 'Oshxona · pastki qator'), own('u', 'Yuklangan'))
    open()
    allChips()
    fireEvent.click(chip('Yasaganlarim')!)
    expect(screen.getByText('Oshxona · pastki qator')).toBeInTheDocument()
    expect(screen.queryByText('Yuklangan')).toBeNull()
  })

  it('shows the remaining items after the last made piece leaves the selected group', () => {
    const upload = own('u', 'Yuklangan')
    shelf(made('m', 'Oshxona'), upload)
    open()
    allChips()
    fireEvent.click(chip('Yasaganlarim')!)
    expect(screen.queryByText('Yuklangan')).toBeNull()
    act(() => shelf(upload))
    expect(chip('Yasaganlarim')).toBeNull()
    expect(screen.getByText('Yuklangan')).toBeInTheDocument()
  })

  it('is not there without one, and «Mening» has the uploads alone', () => {
    shelf(own('u', 'Yuklangan'))
    const first = open()
    allChips()
    expect(chip('Yasaganlarim')).toBeNull()
    first.unmount()
    shelf(made('m', 'Shkaf'), own('u', 'Yuklangan'))
    open()
    allChips()
    fireEvent.click(chip('Mening')!)
    expect(screen.getByText('Yuklangan')).toBeInTheDocument()
    expect(screen.queryByText('Shkaf')).toBeNull()
  })

  it('a made piece alone is not «nothing here», and is found by its name', () => {
    shelf(made('m', 'Shkaf'))
    open()
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'shk' } })
    expect(screen.getByText('Shkaf')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'divan' } })
    expect(screen.queryByText('Shkaf')).toBeNull()
    expect(screen.getByRole('status')).toBeInTheDocument()
  })
})

describe('a card', () => {
  it('has place and remove, and nothing that would change the piece', () => {
    shelf(made('m', 'Shkaf'))
    open()
    const it = within(card('Shkaf'))
    expect(it.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(["+ Qo'shish", "«Shkaf»ni Studiodan o'chirish"])
    expect([...it.queryAllByRole('combobox'), ...it.queryAllByRole('spinbutton')]).toEqual([])
    fireEvent.click(it.getByText("+ Qo'shish"))
    expect(useRoomStore.getState().furniture.map((f) => f.furniture_id)).toEqual(['m'])
  })

  it('tells the price, and when it is not the whole of it', () => {
    shelf(made('m', 'Shkaf'), made('n', 'Javon', { priceUzs: 900_000, priceIncomplete: true }), made('o', 'Tumba', { priceUzs: undefined, priceIncomplete: true }))
    open()
    expect(card('Shkaf').textContent).toMatch(/4.250.000 so'm/)
    expect(card('Shkaf').textContent).not.toContain("narx to'liq emas")
    expect(card('Javon').textContent).toMatch(/900.000 so'm.*narx to'liq emas/)
    expect(card('Tumba').textContent).toContain('narx kiritilmagan')
  })

  it('an image dropped on it does nothing', () => {
    shelf(made('m', 'Shkaf'))
    open()
    fireEvent.drop(card('Shkaf'), { dataTransfer: { files: [new File(['x'], 'wood.png', { type: 'image/png' })], types: ['Files'] } })
    expect(db.getModelFromDb).not.toHaveBeenCalled()
  })

  it('lets the user retry a failed file and only enables placement once it is ready', async () => {
    const piece = made('retry', 'Shkaf', { modelPath: '', remoteUrl: '/retry.glb' })
    const other = globalThis.fetch
    let status = 404
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url === '/retry.glb' ? Promise.resolve(new Response('glTF', { status })) : other(url, init))
    shelf(piece)
    expect(await restoreModel(piece)).toBe(false)
    open()
    const add = within(card('Shkaf')).getByText("+ Qo'shish")
    expect(add).toBeDisabled()
    status = 200
    fireEvent.click(within(card('Shkaf')).getByText('Qayta yuklash'))
    await waitFor(() => expect(add).toBeEnabled())
    expect(useRoomStore.getState().furniture).toEqual([])
    expect(db.saveModelToDb).toHaveBeenCalledTimes(1)
  })

  it('cannot be placed until its file is here', () => {
    shelf(made('m', 'Shkaf', { modelPath: '' }))
    open()
    expect(within(card('Shkaf')).getByText("+ Qo'shish")).toBeDisabled()
  })
})

describe('taking one off', () => {
  const ask = async () => { fireEvent.click(screen.getByLabelText("«Shkaf»ni Studiodan o'chirish")); return screen.findByRole('dialog') }
  const placed = { id: 'f1', furniture_id: 'm', x: 0, y: 0, rotation: 0 }
  beforeEach(() => { shelf(made('m', 'Shkaf'), own('u', 'Yuklangan')); useRoomStore.setState({ furniture: [placed], isDirty: false }) })

  it('is asked first, and says that it goes from every room', async () => {
    open()
    const dialog = await ask()
    expect(dialog.textContent).toContain('hamma xonadan')
    fireEvent.click(within(dialog).getByText('Bekor qilish'))
    await act(async () => {})
    expect(sent).toEqual([])
    expect(useRoomStore.getState().userFurniture).toHaveLength(2)
  })

  it('says whether it can be had again: not once its project is deleted', async () => {
    for (const [mebelProjectId, words] of [['p', "uni qayta qo'shsa bo'ladi"], [undefined, "uni qaytarib bo'lmaydi"]] as const) {
      shelf(made('m', 'Shkaf', { mebelProjectId }))
      const view = open()
      expect((await ask()).textContent).toContain(words)
      view.unmount()
    }
  })

  it('signed out before the server has answered: the shelf is left to the next person', async () => {
    let done!: () => void
    const held = new Promise<void>((r) => { done = r })
    const real = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (i?.method === 'DELETE') await held; return real(u, i) }))
    open()
    fireEvent.click(within(await ask()).getByText("O'chirish"))
    await act(async () => { useRoomStore.setState({ shelfOwner: null }) })
    await act(async () => { done() })
    await waitFor(() => expect(sent).toEqual(['DELETE user-models/m']))
    await act(async () => {})
    expect(useRoomStore.getState()).toMatchObject({ shelfOwner: null, emptyMade: [], userFurniture: [{ id: 'm' }, { id: 'u' }] })
    expect(db.deleteModelFromDb).not.toHaveBeenCalled()
  })

  it('on a yes the server empties it, and then it is off the shelf; the room keeps its place', async () => {
    queryClient.setQueryData([...USER_MODELS_KEY, 'u1'], [{ id: 'm', mebel_part: 'floor', version: 1, url: 'x' }])
    let done!: () => void
    answer = () => new Response(null, { status: 204 })
    const held = new Promise<void>((r) => { done = r })
    const real = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (i?.method === 'DELETE') await held; return real(u, i) }))
    open()
    fireEvent.click(within(await ask()).getByText("O'chirish"))
    await act(async () => {})
    expect(useRoomStore.getState().userFurniture).toHaveLength(2) // not before the server has said so
    await act(async () => { done() })
    await waitFor(() => expect(useRoomStore.getState()).toMatchObject({ emptyMade: ['m'], userFurniture: [{ id: 'u' }], shelfOwner: 'u1' }))
    expect(sent).toEqual(['DELETE user-models/m'])
    expect(useRoomStore.getState()).toMatchObject({ furniture: [placed], isDirty: false })
    expect(db.deleteModelFromDb).toHaveBeenCalledWith('m:v1')
    // The list kept from before would put it back on the shelf when the studio is next opened.
    expect(queryClient.getQueryData([...USER_MODELS_KEY, 'u1'])).toMatchObject([{ id: 'm', is_empty: true }])
  })

  it('when it fails nothing changes, and it is said', async () => {
    answer = () => new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } })
    open()
    fireEvent.click(within(await ask()).getByText("O'chirish"))
    expect(await screen.findByText("Mebelni o'chirib bo'lmadi")).toBeInTheDocument()
    expect(useRoomStore.getState()).toMatchObject({ emptyMade: [], userFurniture: [{ id: 'm' }, { id: 'u' }], furniture: [placed] })
    expect(db.deleteModelFromDb).not.toHaveBeenCalled()
  })

  it('an upload goes at once, as it always has', () => {
    open()
    fireEvent.click(screen.getByLabelText("Modelni o'chirish"))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useRoomStore.getState().userFurniture.map((e) => e.id)).toEqual(['m'])
    expect(useRoomStore.getState().emptyMade).toEqual([])
  })
})
