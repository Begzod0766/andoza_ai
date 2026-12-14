import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactElement } from 'react'
import { useRoomStore } from '@/store/roomStore'
import { MontajSection } from './MontajSection'

const getMaterials = vi.fn()
vi.mock('@/lib/api/materials', () => ({ getMaterials: (...args: unknown[]) => getMaterials(...args) }))

// The section lists shop products for each placed device (2026-12-14): none by default.
function render(ui: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return rtlRender(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>)
}

const point = (id: string, type: 'socket1' | 'switch1' | 'ac', wallId = 'A', heightMm = 300) => ({ id, type, wallId, positionMm: 500, heightMm })

beforeEach(() => {
  useRoomStore.setState({ electricals: [], surfaces: {} })
  getMaterials.mockReset()
  getMaterials.mockResolvedValue([])
})

describe('MontajSection', () => {
  it('says how to add the first point when there are none, instead of an empty shell', () => {
    render(<MontajSection />)
    expect(screen.getByText("Elektr nuqtalari yo'q")).toBeInTheDocument()
    expect(screen.getByText(/devorni bosing/i)).toBeInTheDocument()
    expect(screen.queryByText(/sozlamalar yo'q/)).toBeNull()
  })

  it('lists the placed points by kind with how many of each and where they are', () => {
    useRoomStore.setState({ electricals: [point('1', 'socket1', 'A', 300), point('2', 'socket1', 'B', 1100), point('3', 'switch1', 'D', 900)] })
    render(<MontajSection />)
    expect(screen.getByText('Elektr nuqtalari (3)')).toBeInTheDocument()
    expect(screen.getByText('Rozetka · 2')).toBeInTheDocument()
    expect(screen.getByText('Kalit (1 tugmali) · 1')).toBeInTheDocument()
    expect(screen.getByText('Devor A · 30 sm balandlikda')).toBeInTheDocument()
    expect(screen.getByText('Devor B · 110 sm balandlikda')).toBeInTheDocument()
  })

  it('takes one point off, and only that one', () => {
    useRoomStore.setState({ electricals: [point('1', 'socket1', 'A'), point('2', 'ac', 'C', 2200)] })
    render(<MontajSection />)
    fireEvent.click(screen.getByLabelText(/Konditsionerni olib tashlash/))
    expect(useRoomStore.getState().electricals.map((e) => e.id)).toEqual(['1'])
    expect(screen.queryByText(/Konditsioner ·/)).toBeNull()
  })
})

describe('MontajSection: a hood socket (kitchen re-check 2026-11-19 R5)', () => {
  it('a socket placed at the hood\'s height reads as the hood\'s, not a plain socket', () => {
    useRoomStore.setState({ electricals: [point('h', 'socket1', 'C', 2000), point('w', 'socket1', 'C', 1100)] })
    render(<MontajSection />)
    expect(screen.getByText('Devor C · 200 sm balandlikda · Vityajka rozetkasi')).toBeInTheDocument()
    expect(screen.getByText('Devor C · 110 sm balandlikda')).toBeInTheDocument()
  })
})

describe('MontajSection compact (radiators first, phone QA 2026-12-07)', () => {
  it('says there are no points in a short line, not a centred block', () => {
    render(<MontajSection compact />)
    const note = screen.getByTestId('montaj-empty')
    expect(note.className).not.toContain('py-6')
    // Phone QA 2026-12-07 #3: one short muted line — no bold heading, no two-line hint under it.
    expect(note.textContent).toBe("Elektr nuqtalari yo'q")
    expect(note.className).toContain('text-ink-muted')
    expect(note.querySelector('.font-semibold')).toBeNull()
    expect(screen.queryByText(/devorni bosing/i)).toBeNull()
  })
})

describe('MontajSection: shop products for the placed devices (seller electrical, 2026-12-14)', () => {
  const product = (id: string, smeta_key: string, extra: Record<string, unknown> = {}) => ({
    id, store_id: 's1', category: 'rozetka', name_uz: `Mahsulot ${id}`, unit: 'dona', price_uzs: 38_000,
    color_hex: null, texture_key: null, pbr_roughness: 0.4, store_name: 'Elektro Savdo', smeta_key, ...extra,
  })
  const byKey = (rows: Record<string, unknown[]>) =>
    getMaterials.mockImplementation(async (q: { smeta_key: string }) => rows[q.smeta_key] ?? [])

  it('offers the shop sockets for a placed double socket and keeps the pick under smeta:rozetka_2', async () => {
    byKey({ rozetka_2: [product('d', 'rozetka_2', { name_uz: 'Schneider Atlas qo\'sh', color_hex: '#FFFFFF' })] })
    useRoomStore.setState({ electricals: [{ id: '1', type: 'socket2', wallId: 'A', positionMm: 500, heightMm: 300 }] })
    render(<MontajSection />)
    const option = await screen.findByRole('option', { name: /Schneider Atlas/ })
    expect(option.textContent).toContain('Elektro Savdo')
    fireEvent.click(option)
    expect(useRoomStore.getState().surfaces['smeta:rozetka_2']).toBe('d')
  })

  it('asks for the device keys of the placed types only, and the cable; no list for the air conditioner', async () => {
    useRoomStore.setState({ electricals: [
      { id: '1', type: 'switch2', wallId: 'A', positionMm: 500, heightMm: 900 },
      { id: '2', type: 'ac', wallId: 'B', positionMm: 500, heightMm: 2200 },
    ] })
    render(<MontajSection />)
    await waitFor(() => expect(getMaterials).toHaveBeenCalledTimes(2))
    const keys = getMaterials.mock.calls.map((c) => (c[0] as { smeta_key: string }).smeta_key).sort()
    expect(keys).toEqual(['kabel', 'vyklyuchatel_2'])
  })

  it('a cooker socket adds the 3×6 cable list; a panel shows its modules and a cable its section', async () => {
    byKey({
      kabel_kuch: [product('k6', 'kabel_kuch', { name_uz: 'VVG 3×6', unit: 'm', cable_mm2: 6 })],
      shchit: [product('p', 'shchit', { name_uz: 'ABB Mistral', panel_modules: 12 })],
    })
    useRoomStore.setState({ electricals: [
      { id: '1', type: 'socket_power', wallId: 'A', positionMm: 500, heightMm: 300 },
      { id: '2', type: 'panel', wallId: 'B', positionMm: 500, heightMm: 1700 },
    ] })
    render(<MontajSection />)
    expect((await screen.findByRole('option', { name: /VVG 3×6/ })).textContent).toContain('3×6 mm²')
    expect((await screen.findByRole('option', { name: /ABB Mistral/ })).textContent).toContain('12 modul')
  })
})
