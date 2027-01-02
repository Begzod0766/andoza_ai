/** The cards of the user's own models in the Mebel panel: what is done to one reaches the server's model only when it is that one. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'
import { queryClient } from '@/lib/queryClient'
import { useRoomStore, type UserFurnitureEntry } from '@/store/roomStore'
import { MebelSection } from './MebelSection'

vi.mock('@react-three/drei', () => ({ useGLTF: Object.assign(() => ({}), { preload: () => {}, clear: () => {} }) }))
vi.mock('@/lib/modelDb', () => ({
  getModelFromDb: vi.fn().mockResolvedValue(null), saveModelToDb: vi.fn(), deleteModelFromDb: vi.fn(), arrayBufferToBlobUrl: vi.fn(),
}))

const own = (over: Partial<UserFurnitureEntry> = {}): UserFurnitureEntry => ({
  id: 'own-1', name: 'Stul', emoji: '📦', blobId: 'own-1', modelPath: 'blob:own-1', scale: 1,
  sizeM: { w: 1.2, d: 0.5, h: 0.9 }, hasTextures: true, category: 'stol', placement: 'pol', priceUzs: 600_000, ...over,
})

/** What was asked of `/user-models/…`, in order. */
let asked: string[]
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 10)) })
const field = () => screen.getByTitle<HTMLInputElement>(/^Taxminiy narx/)
const show = (entry: UserFurnitureEntry) => {
  useRoomStore.setState({ userFurniture: [entry], furniture: [], roomType: null, name: 'Xona' })
  render(<MemoryRouter><QueryClientProvider client={queryClient}><FeedbackProvider><MebelSection /></FeedbackProvider></QueryClientProvider></MemoryRouter>)
}

beforeEach(() => {
  asked = []
  queryClient.clear()
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(String(input), 'http://x').pathname
    if (path.includes('/user-models/')) asked.push(`${init?.method} ${path.split('/').pop()}${init?.body ? ` ${init.body}` : ''}`)
    return init?.method === 'DELETE' ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(path.includes('/user-models/') ? {} : []), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('removing one', () => {
  const remove = async () => { fireEvent.click(screen.getByRole('button', { name: "Modelni o'chirish" })); await settle() }

  it("takes the server's copy along", async () => {
    show(own({ serverId: 's1' }))
    await remove()
    expect(asked).toEqual(['DELETE s1'])
    expect(useRoomStore.getState().userFurniture).toEqual([])
  })

  // Codex, 2027-01-02, finding 1.
  it('that is a part taken off another model deletes nothing on the server, though it was linked by its name once', async () => {
    show(own({ emoji: '🧩', serverId: 's1' }))
    await remove()
    expect(asked).toEqual([])
    expect(useRoomStore.getState().userFurniture).toEqual([])
  })
})

describe('an edit on its card', () => {
  it('goes to the server, and stays marked when it did not arrive', async () => {
    show(own({ serverId: 's1' }))
    fireEvent.change(field(), { target: { value: '5000' } })
    await settle()
    vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'))
    fireEvent.change(screen.getByDisplayValue('Stol'), { target: { value: 'shkaf' } })
    await settle()
    expect(asked).toEqual(['PATCH s1 {"price_uzs":5000}'])
    expect(useRoomStore.getState().userFurniture[0]).toMatchObject({ priceUzs: 5000, category: 'shkaf', unsent: { category: expect.any(Number) } })
    expect(useRoomStore.getState().userFurniture[0].unsent).not.toHaveProperty('priceUzs')
  })
})

// The server takes whole so'm only, and refused the rest (M-2 of the check of PR #721). Rounded at every key, with the
// field showing that at once, "12,50" was 130 and "1,500,000" was 200 (N-3 of its recheck).
describe('a price typed by hand', () => {
  const price = () => useRoomStore.getState().userFurniture[0].priceUzs
  /** A key at a time, after what the field shows by then. */
  const type = (text: string) => {
    fireEvent.focus(field())
    fireEvent.change(field(), { target: { value: '' } })
    for (const key of text) fireEvent.change(field(), { target: { value: field().value + key } })
  }

  it.each([
    ['1500000', 1_500_000], ['12.50', 13], ['12,50', 13], ['12.4', 12], ['12.', 12], ['1,500,000', 1_500_000], ['1.500.000', 1_500_000], ['1 500 000', 1_500_000],
    ['1,500.50', 1501], ['-500', 500], ['0', 0], ['', 0],
  ])('"%s" stays as it is typed, goes as whole so\'m, and is shown so once the field is left', async (typed, sum) => {
    show(own({ serverId: 's1' }))
    type(typed)
    expect([field().value, price()]).toEqual([typed, sum])
    fireEvent.blur(field())
    expect(field().value).toBe(String(sum))
    await settle()
    expect(asked.at(-1)).toBe(`PATCH s1 {"price_uzs":${sum}}`)
  })

  it('a key that does not change the sum sends nothing', async () => {
    show(own({ serverId: 's1', priceUzs: 12 }))
    fireEvent.change(field(), { target: { value: '12.' } })
    fireEvent.change(field(), { target: { value: '12.4' } })
    await settle()
    expect([asked, useRoomStore.getState().userFurniture[0].unsent]).toEqual([[], undefined])
  })
})

describe('the price of a part taken off another model', () => {
  it('stays on this device', async () => {
    show(own({ part: true, serverId: 's1' }))
    fireEvent.change(field(), { target: { value: '5000' } })
    await settle()
    expect(useRoomStore.getState().userFurniture[0].priceUzs).toBe(5000)
    expect(asked).toEqual([])
  })
})
