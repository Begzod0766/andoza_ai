/**
 * The shop-model cards in the Mebel panel. The panel rebuilds each card's data
 * field by field, so a field added to the entry has to be carried across by hand:
 * the shop's call / Telegram buttons were once built, unit-tested and still never
 * showed, because that hand-off was missing. This renders the real panel and checks
 * the buttons reach the card.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'
import { MebelSection } from './MebelSection'
import { useAuthStore } from '@/store/authStore'
import { useRoomStore } from '@/store/roomStore'
import { asGuest, asRegistered, inAppWithChannel, resetGuestMode } from '@/lib/__tests__/guestTestUtils'

const getStores = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<object>()), getStores: (...a: unknown[]) => getStores(...a) }))
// No WebGL / IndexedDB in the test environment; the cards do not need either.
vi.mock('@react-three/drei', () => ({ useGLTF: Object.assign(() => ({}), { preload: () => {}, clear: () => {} }) }))
vi.mock('@/lib/modelDb', () => ({
  getModelFromDb: vi.fn().mockResolvedValue(null),
  saveModelToDb: vi.fn(),
  deleteModelFromDb: vi.fn(),
  arrayBufferToBlobUrl: vi.fn(),
}))

const model = (over: Record<string, unknown> = {}) => ({
  id: 'm1', store_id: 's1', store_name: 'Hamkor Qurilish', category: 'karavot', room_type: null,
  placement: 'pol' as const, name_uz: 'Karavot 1', price_uzs: 4_500_000, glb_url: 'https://x/m.glb',
  thumbnail_url: null, footprint_w: 232, footprint_d: 197, ...over,
})
const shop = (over: Record<string, unknown> = {}) => ({
  id: 's1', name: 'Hamkor Qurilish', district: null, phone: '+998901234567', telegram: null,
  logo_color: null, partner_tier: 'standard', ...over,
})

function renderPanel() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Under a router like the Studio itself: the shop dialog's guest gate can send to /login.
  return render(<MemoryRouter><QueryClientProvider client={qc}><FeedbackProvider><MebelSection /></FeedbackProvider></QueryClientProvider></MemoryRouter>)
}

// The room store is module-level: a room type one test set (a bathroom) would
// otherwise filter the next test's models out of sight, whatever the order.
const initialRoom = useRoomStore.getState()

beforeEach(() => {
  getStores.mockReset()
  useRoomStore.setState(initialRoom, true)
  useRoomStore.getState().setCatalogFurniture([])
})

describe('Mebel panel — shop contact on a model card', () => {
  it('keeps estimated models, but only lets an admin opt into QA uploads', () => {
    getStores.mockResolvedValue([shop()])
    useRoomStore.getState().setCatalogFurniture([
      model({ id: 'sample', price_estimated: true }),
      model({ id: 'qa', studio_fixture: true, name_uz: 'QA Mobile' }),
    ])
    const first = renderPanel()
    expect(screen.getByText('Karavot 1')).toBeInTheDocument()
    expect(screen.queryByText('QA Mobile')).toBeNull()
    expect(screen.queryByText(/Sinov modellarini/)).toBeNull()
    first.unmount()
    try {
      useAuthStore.setState({ user: { is_admin: true } as never })
      const second = renderPanel()
      expect(screen.queryByText('QA Mobile')).toBeNull()
      fireEvent.click(screen.getByLabelText(/Sinov modellarini/))
      expect(screen.getByText('QA Mobile')).toBeInTheDocument()
      second.unmount()
    } finally {
      resetGuestMode()
    }
  })

  it("puts a call button on a shop's model once the shop list arrives", async () => {
    getStores.mockResolvedValue([shop()])
    useRoomStore.getState().setCatalogFurniture([model()])
    renderPanel()

    const call = await screen.findByRole('link', { name: /Qo'ng'iroq qilish/ })
    expect(call).toHaveAttribute('href', 'tel:+998901234567')
    expect(screen.queryByRole('link', { name: /Telegramda yozish/ })).toBeNull() // that shop gave no Telegram
  })

  it('offers both call and Telegram when the shop has both', async () => {
    getStores.mockResolvedValue([shop({ telegram: '@mebelplus' })])
    useRoomStore.getState().setCatalogFurniture([model()])
    renderPanel()

    expect(await screen.findByRole('link', { name: /Telegramda yozish/ })).toHaveAttribute('href', 'https://t.me/mebelplus')
    expect(screen.getByRole('link', { name: /Qo'ng'iroq qilish/ })).toBeInTheDocument()
  })

  it('shows no buttons for a model whose shop has no usable contact, nor for one with no shop', async () => {
    getStores.mockResolvedValue([shop({ phone: null, telegram: 'javascript:alert(1)' })])
    useRoomStore.getState().setCatalogFurniture([model(), model({ id: 'm2', store_id: null, store_name: null, name_uz: 'Divan' })])
    renderPanel()

    await screen.findByText('Karavot 1')
    await waitFor(() => expect(getStores).toHaveBeenCalled())
    expect(screen.queryByRole('link', { name: /Qo'ng'iroq|Telegramda/ })).toBeNull()
  })

  it('still lists the models while the shop list is loading or fails', async () => {
    getStores.mockRejectedValue(new Error('offline'))
    useRoomStore.getState().setCatalogFurniture([model()])
    renderPanel()
    expect(await screen.findByText('Karavot 1')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Qo'ng'iroq/ })).toBeNull()
  })

  it('has no way to add a model: only sellers and admins add models, not studio users', async () => {
    getStores.mockResolvedValue([])
    useRoomStore.getState().setCatalogFurniture([model()])
    const { container } = renderPanel()
    await screen.findByText('Karavot 1')

    expect(screen.queryByText(/Model yuklash/)).toBeNull()
    expect(screen.queryByText(/Rasmdan 3D model/)).toBeNull()
    expect(screen.queryByText(/Papka orqali/)).toBeNull()
    // The only file input left is the one for skinning a model with an image.
    const fileInputs = [...container.querySelectorAll<HTMLInputElement>('input[type=file]')]
    expect(fileInputs.every((i) => i.accept === 'image/*')).toBe(true)
  })
})

describe('Mebel panel follows the room type (spec 2026-11-08)', () => {
  const rows = [
    model({ id: 'vanna', name_uz: 'Vanna 1', category: 'boshqa', room_type: 'hammom' }),
    model({ id: 'desk', name_uz: 'Стол Nord', category: 'stol', room_type: null }),
    model({ id: 'sofa', name_uz: 'Divan 1', category: 'divan', room_type: 'mehmonxona' }),
  ]

  it("a bathroom's \"All\" list shows only what suits a bathroom", async () => {
    getStores.mockResolvedValue([])
    useRoomStore.setState({ roomType: 'hammom', name: 'Hammom' })
    useRoomStore.getState().setCatalogFurniture(rows as never)
    renderPanel()
    expect(await screen.findByText('Vanna 1')).toBeInTheDocument()
    expect(screen.queryByText('Стол Nord')).toBeNull()
    expect(screen.queryByText('Divan 1')).toBeNull()
  })

  it('the "Santexnika" chip shows only plumbing fixtures', async () => {
    getStores.mockResolvedValue([])
    useRoomStore.setState({ roomType: null, name: 'Xona' })
    useRoomStore.getState().setCatalogFurniture(rows as never)
    renderPanel()
    expect(screen.queryByRole('button', { name: 'Santexnika' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Boshqa toifalar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Santexnika' }))
    expect(screen.getByRole('button', { name: 'Santexnika' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(screen.queryByText('Divan 1')).toBeNull())
    expect(screen.getByText('Vanna 1')).toBeInTheDocument()
  })

  it('searches within a category and clears both filters from the empty state', () => {
    getStores.mockResolvedValue([])
    useRoomStore.setState({ roomType: null, name: 'Xona', catalogFurniture: rows as never })
    renderPanel()
    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: ' NORD ' } })
    expect(screen.getByText('Стол Nord')).toBeInTheDocument()
    expect(screen.queryByText('Divan 1')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Divan / kreslo' }))
    expect(screen.getByText('Mos model topilmadi.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Filtrlarni tozalash' }))
    expect(input).toHaveValue('')
    expect(screen.getByText('Divan 1')).toBeInTheDocument()
    expect(screen.getByText('Стол Nord')).toBeInTheDocument()
  })

  it('a room of no type lists everything, as before', async () => {
    getStores.mockResolvedValue([])
    useRoomStore.setState({ roomType: null, name: 'Xona' })
    useRoomStore.getState().setCatalogFurniture(rows as never)
    renderPanel()
    expect(await screen.findByText('Divan 1')).toBeInTheDocument()
    expect(screen.getByText('Стол Nord')).toBeInTheDocument()
  })
})

describe('Mebel panel — a card\'s size (kitchen QA 2026-11-18 K8)', () => {
  it('reads in metres to the centimetre, not float noise', async () => {
    getStores.mockResolvedValue([])
    useRoomStore.getState().setCatalogFurniture([model({ footprint_w: 36.700000000000005, footprint_d: 400 })])
    renderPanel()
    expect(await screen.findByText('0.37×4 m')).toBeInTheDocument()
  })
})

describe('Mebel panel — shop inquiry in guest mode', () => {
  afterEach(resetGuestMode)

  it('guest: the inquiry button asks for registration once and opens no dialog', async () => {
    const post = inAppWithChannel()
    asGuest()
    getStores.mockResolvedValue([shop()])
    useRoomStore.getState().setCatalogFurniture([model()])
    renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: "Do'konga murojaat" }))
    expect(post).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith('{"feature":"contact"}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('registered: the inquiry button opens the dialog', async () => {
    const post = inAppWithChannel()
    asRegistered()
    getStores.mockResolvedValue([shop()])
    useRoomStore.getState().setCatalogFurniture([model()])
    renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: "Do'konga murojaat" }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })
})

describe('Mebel panel — owned («Sizniki») pieces in the placed list', () => {
  const sofa = { id: 'o1', furniture_id: 'sofa-x', name: 'Divan Sizniki', x: 0, y: 0, rotation: 0, owned: true as const }
  it('a removed owned piece is dimmed with its status, has no ✕, and «Qoladi» brings it back', () => {
    getStores.mockResolvedValue([])
    useRoomStore.setState({ furniture: [{ ...sofa, removed: true }] })
    renderPanel()
    expect(screen.getByText('Divan Sizniki')).toBeInTheDocument()
    expect(screen.getByText('Olib tashlanadi')).toBeInTheDocument()
    expect(screen.queryByText('✕')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Qoladi' }))
    expect(useRoomStore.getState().furniture[0].removed).toBeUndefined()
  })
  it('a staying owned piece keeps its ✕', () => {
    getStores.mockResolvedValue([])
    useRoomStore.setState({ furniture: [sofa] })
    renderPanel()
    expect(screen.getByText('✕')).toBeInTheDocument()
  })
})

it('marks an estimated shop price on the card and leaves confirmed prices alone', () => {
  getStores.mockResolvedValue([shop()])
  useRoomStore.getState().setCatalogFurniture([model({price_estimated: true}), model({id:'m2', name_uz:'Karavot 2'})])
  renderPanel()
  expect(screen.getAllByText(/≈/)).toHaveLength(1)
})
