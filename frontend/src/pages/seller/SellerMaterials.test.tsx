import { describe, it, expect, vi, beforeEach } from 'vitest'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SellerMaterials } from './SellerMaterials'

const api = vi.hoisted(() => ({
  listMyMaterials: vi.fn(),
  addMyMaterial: vi.fn(),
  updateMyMaterial: vi.fn(),
  deleteMyMaterial: vi.fn(),
}))
vi.mock('@/lib/api', () => ({
  ...Object.fromEntries(Object.entries(api).map(([k, v]) => [k, (...a: unknown[]) => v(...a)])),
}))
// jsdom decodes no image: every photo is a 4:3 landscape.
vi.mock('./photoAspect', () => ({
  fileAspect: () => Promise.resolve(4 / 3),
  urlAspect: () => Promise.resolve(4 / 3),
}))

const row = (over: Record<string, unknown> = {}) => ({
  id: 'm1', category: 'plitka', name: 'Oq marmar', price_uzs: 150000, image_url: 'http://x/m.webp',
  status: 'approved', moderation_note: null, finish: 'glossy', tile_w_mm: 600, tile_h_mm: 600, surface: 'pol',
  thickness_mm: null, face_w_mm: null, face_h_mm: null, created_at: '2026-12-14', ...over,
})

function renderIt() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider><SellerMaterials /></FeedbackProvider>
    </QueryClientProvider>,
  )
}

const file = () => new File(['x'], 'a.jpg', { type: 'image/jpeg' })

function fillCommon() {
  fireEvent.change(screen.getByLabelText('Rasm'), { target: { files: [file()] } })
  fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: ' Oq marmar ' } })
  fireEvent.change(screen.getByLabelText("Narxi (so'm/m²)"), { target: { value: '150000' } })
}

beforeEach(() => Object.values(api).forEach((f) => f.mockReset()))

describe('SellerMaterials', () => {
  it('lists kind, status, price per m² and the tile summary', async () => {
    api.listMyMaterials.mockResolvedValue([
      row(),
      row({ id: 'm2', category: 'laminat', name: 'Dub', status: 'rejected', moderation_note: 'Rasm xira', finish: null, tile_w_mm: null, tile_h_mm: null, surface: null, thickness_mm: 8, face_w_mm: 760, face_h_mm: 570 }),
    ])
    renderIt()
    expect(await screen.findByText('Oq marmar')).toBeInTheDocument()
    expect(screen.getAllByText("150 000 so'm/m²").length).toBe(2)
    expect(screen.getByText('Pol · 60×60 sm · Glyanets')).toBeInTheDocument()
    expect(screen.getByText('Rasm 76×57 sm · 8 mm')).toBeInTheDocument()
    expect(screen.getByText(/Rasm xira/)).toBeInTheDocument()
  })

  it('adds a tile: pick the kind, then where, size and finish, nothing chosen in advance', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    fireEvent.click(screen.getByRole('button', { name: 'Kafel' }))
    const save = screen.getByRole('button', { name: 'Saqlash' })
    fillCommon()
    expect(screen.getByRole('radio', { name: '60×60 sm' })).toHaveAttribute('aria-checked', 'false')
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: 'Pol va devor' }))
    fireEvent.click(screen.getByRole('radio', { name: '30×60 sm' }))
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: 'Mat' }))
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(api.addMyMaterial).toHaveBeenCalledWith(expect.any(File), {
      category: 'plitka', name: 'Oq marmar', priceUzs: 150000, surface: 'both', tile_w_mm: 300, tile_h_mm: 600, finish: 'matte',
    }))
    expect(await screen.findByText("Admin tasdiqlagach Studio'da ko'rinadi.")).toBeInTheDocument()
  })

  it('adds a laminate with its real photo size from the plank width and count', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'laminat' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    fireEvent.click(screen.getByRole('button', { name: 'Laminat' }))
    fillCommon()
    const save = screen.getByRole('button', { name: 'Saqlash' })
    fireEvent.click(screen.getByRole('radio', { name: '190 mm' }))
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: '3' }))
    expect(await screen.findByText('Rasm polda 76×57 sm bo\'lib yotadi')).toBeInTheDocument()
    await waitFor(() => expect(save).toBeEnabled())
    fireEvent.click(save)
    await waitFor(() => expect(api.addMyMaterial).toHaveBeenCalledWith(expect.any(File), {
      category: 'laminat', name: 'Oq marmar', priceUzs: 150000, face_w_mm: 760, face_h_mm: 570,
    }))
  })

  it('edits an approved tile: no photo field, only what changed is sent', async () => {
    api.listMyMaterials.mockResolvedValue([row()])
    api.updateMyMaterial.mockResolvedValue(row({ status: 'pending', price_uzs: 160000 }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
    expect(await screen.findByLabelText('Nomi')).toHaveValue('Oq marmar')
    expect(screen.queryByLabelText('Rasm')).not.toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '60×60 sm' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.change(screen.getByLabelText("Narxi (so'm/m²)"), { target: { value: '160000' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Mat' }))
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyMaterial).toHaveBeenCalledWith('m1', { priceUzs: 160000, finish: 'matte' }, null))
  })
})
