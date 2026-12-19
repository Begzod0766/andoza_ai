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

  it('groups a paint price by three and keeps the range error working', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'boyoq' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    fireEvent.click(screen.getByRole('button', { name: "Bo'yoq" }))
    const price = screen.getByLabelText("Bir banka narxi, so'm")
    fireEvent.change(price, { target: { value: '1 250 000' } })
    expect(price).toHaveValue('1 250 000')
    fireEvent.change(price, { target: { value: '25000000' } })
    expect(screen.getByRole('alert')).toHaveTextContent("1 000 dan 20 000 000 so'mgacha")
    fireEvent.change(price, { target: { value: '95000' } })
    expect(price).toHaveValue('95 000')
    expect(screen.queryByRole('alert')).toBeNull()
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

  it('lists paint per can and a door per piece, both with an edit button', async () => {
    const none = { finish: null, tile_w_mm: null, tile_h_mm: null, surface: null }
    api.listMyMaterials.mockResolvedValue([
      row({ id: 'p1', category: 'boyoq', unit: 'dona', name: 'Oq bo\'yoq', price_uzs: 95000, ...none, finish: 'matte', color_hex: '#FFFFFF', pack_qty: 10, pack_unit: 'litr', coverage_m2: null, brand: null }),
      row({ id: 'd1', category: 'eshik', unit: 'dona', name: 'Yong\'oq eshik', price_uzs: 1200000, ...none, width_mm: 800, height_mm: 2000, door_kind: 'hinged', door_use: 'ichki' }),
    ])
    renderIt()
    expect(await screen.findByText('Oq bo\'yoq')).toBeInTheDocument()
    expect(screen.getByText("95 000 so'm/banka")).toBeInTheDocument()
    expect(screen.getByText("1 200 000 so'm/dona")).toBeInTheDocument()
    expect(screen.getByText("Bo'yoq")).toBeInTheDocument()
    expect(screen.getByText('Eshik')).toBeInTheDocument()
    expect(screen.getByText('#FFFFFF · Mat · 10 litr')).toBeInTheDocument()
    expect(screen.getByText('800×2000 mm · Bir tabaqali · Ichki')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Tahrirlash' })).toHaveLength(2)
  })

  it('adds a paint without a photo: colour, finish, can unit and size, nothing chosen in advance', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'boyoq' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    fireEvent.click(screen.getByRole('button', { name: "Bo'yoq" }))
    expect(screen.getByLabelText('Rasm (ixtiyoriy)')).toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'Saqlash' })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Oq bo\'yoq' } })
    fireEvent.change(screen.getByLabelText("Bir banka narxi, so'm"), { target: { value: '95000' } })
    for (const name of ['Mat', 'Yarim mat', 'Glyanets', 'litr', 'kg', '#F5F0E8']) {
      expect(screen.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'false')
    }
    fireEvent.click(screen.getByRole('radio', { name: '#F5F0E8' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Yarim mat' }))
    fireEvent.change(screen.getByLabelText('Banka hajmi'), { target: { value: '2.5' } })
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: 'kg' }))
    // A kg can needs its coverage: the label drops «ixtiyoriy».
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText("1 kg necha m² bo'yaydi"), { target: { value: '6' } })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(api.addMyMaterial).toHaveBeenCalledWith(null, {
      category: 'boyoq', name: 'Oq bo\'yoq', priceUzs: 95000, color_hex: '#F5F0E8', finish: 'satin', pack_unit: 'kg', pack_qty: 2.5, coverage_m2: 6,
    }))
  })

  it('adds a window: photo, size, scheme, frame and panes', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'deraza' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    fireEvent.click(screen.getByRole('button', { name: 'Deraza' }))
    const save = screen.getByRole('button', { name: 'Saqlash' })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'PVX deraza' } })
    fireEvent.change(screen.getByLabelText("Bir dona narxi, so'm"), { target: { value: '1500000' } })
    fireEvent.change(screen.getByLabelText('Eni, mm'), { target: { value: '1200' } })
    fireEvent.change(screen.getByLabelText("Bo'yi, mm"), { target: { value: '140' } })
    expect(screen.getByText("300 dan 3000 gacha bo'lsin")).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText("Bo'yi, mm"), { target: { value: '1400' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Burilib-qayriladigan' }))
    fireEvent.click(screen.getByRole('radio', { name: 'PVX' }))
    fireEvent.click(screen.getByRole('radio', { name: '2 qavat' }))
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Rasm'), { target: { files: [file()] } })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(api.addMyMaterial).toHaveBeenCalledWith(expect.any(File), {
      category: 'deraza', name: 'PVX deraza', priceUzs: 1500000, width_mm: 1200, height_mm: 1400,
      window_opening: 'tilt_turn', frame_material: 'pvc', glazing: 2,
    }))
  })

  it('edits a door: shows its fields, sends what changed and clears an emptied colour', async () => {
    api.listMyMaterials.mockResolvedValue([row({
      id: 'd1', category: 'eshik', unit: 'dona', name: 'Eshik', status: 'pending', price_uzs: 1200000, finish: null, tile_w_mm: null, tile_h_mm: null, surface: null,
      width_mm: 800, height_mm: 2000, door_kind: 'hinged', door_use: 'ichki', color_hex: '#8B5A2B', brand: null,
    })])
    api.updateMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'eshik' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Tahrirlash' }))
    expect(await screen.findByLabelText('Eni, mm')).toHaveValue(800)
    expect(screen.getByRole('radio', { name: 'Bir tabaqali' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'Kirish' }))
    fireEvent.change(screen.getByLabelText('Rang kodi (#RRGGBB)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyMaterial).toHaveBeenCalledWith('d1', { door_use: 'kirish', color_hex: '' }, null))
  })

  it('adds a stretch film without a photo: finish and colour, priced per m²', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'natyajnoy' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    fireEvent.click(screen.getByRole('button', { name: 'Natyajnoy plyonka' }))
    const save = screen.getByRole('button', { name: 'Saqlash' })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'MSD mat oq' } })
    fireEvent.change(screen.getByLabelText("Narxi (so'm/m²)"), { target: { value: '85000' } })
    for (const name of ['Mat', 'Yaltiroq', '#FFFFFF']) {
      expect(screen.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'false')
    }
    fireEvent.click(screen.getByRole('radio', { name: 'Mat' }))
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: '#FFFFFF' }))
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(api.addMyMaterial).toHaveBeenCalledWith(null, {
      category: 'natyajnoy', name: 'MSD mat oq', priceUzs: 85000, finish: 'matte', color_hex: '#FFFFFF',
    }))
  })

  it('lists a gypsum board per sheet and edits its thickness', async () => {
    api.listMyMaterials.mockResolvedValue([row({
      id: 'g1', category: 'gipsokarton', unit: 'dona', name: 'Knauf', status: 'approved', price_uzs: 65000, image_url: null,
      finish: null, tile_w_mm: null, tile_h_mm: null, surface: null, width_mm: 1200, height_mm: 2500, thickness_mm: 12.5, pack_qty: 3, pack_unit: 'm2',
    })])
    api.updateMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'gipsokarton' }))
    renderIt()
    expect(await screen.findByText("65 000 so'm/list")).toBeInTheDocument()
    expect(screen.getByText('1200×2500 mm · 12.5 mm')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tahrirlash' }))
    expect(await screen.findByLabelText('Bir list narxi, so\'m')).toHaveValue('65 000')
    fireEvent.change(screen.getByLabelText('Qalinligi (mm, ixtiyoriy)'), { target: { value: '9.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyMaterial).toHaveBeenCalledWith('g1', { thickness_mm: 9.5 }, null))
  })

  it('lists each kind with its own price unit: m² film, list board, m cable, dona for the rest', async () => {
    const bare = { finish: null, tile_w_mm: null, tile_h_mm: null, surface: null, image_url: null, status: 'pending' }
    api.listMyMaterials.mockResolvedValue([
      row({ ...bare, id: 'a', category: 'natyajnoy', unit: 'm2', price_uzs: 1000, color_hex: '#FFFFFF', finish: 'matte' }),
      row({ ...bare, id: 'b', category: 'gipsokarton', unit: 'dona', price_uzs: 2000, width_mm: 1200, height_mm: 2500 }),
      row({ ...bare, id: 'c', category: 'kabel', unit: 'm', price_uzs: 3000, smeta_key: 'kabel', cable_mm2: 2.5 }),
      row({ ...bare, id: 'd', category: 'profil', unit: 'dona', price_uzs: 4000, pack_qty: 3, pack_unit: 'm' }),
      row({ ...bare, id: 'e', category: 'rozetka', unit: 'dona', price_uzs: 5000, smeta_key: 'rozetka' }),
      row({ ...bare, id: 'f', category: 'boyler', unit: 'dona', price_uzs: 6000, smeta_key: 'boyler', volume_l: 80 }),
    ])
    renderIt()
    expect(await screen.findByText("1 000 so'm/m²")).toBeInTheDocument()
    expect(screen.getByText("2 000 so'm/list")).toBeInTheDocument()
    expect(screen.getByText("3 000 so'm/m")).toBeInTheDocument()
    expect(screen.getByText("4 000 so'm/dona")).toBeInTheDocument()
    expect(screen.getByText("5 000 so'm/dona")).toBeInTheDocument()
    expect(screen.getByText("6 000 so'm/dona")).toBeInTheDocument()
    expect(screen.getByText('3×2.5 mm²')).toBeInTheDocument()
    // Every kind can be edited now.
    expect(screen.getAllByRole('button', { name: 'Tahrirlash' })).toHaveLength(6)
  })

  it('adds a socket without a photo: variant required, colour optional, nothing chosen in advance', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'rozetka' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    expect(screen.getByRole('heading', { name: 'Elektr' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Santexnika' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Rozetka' }))
    const save = screen.getByRole('button', { name: 'Saqlash' })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Atlas' } })
    fireEvent.change(screen.getByLabelText("Bir dona narxi, so'm"), { target: { value: '45000' } })
    for (const r of screen.getAllByRole('radio')) expect(r).toHaveAttribute('aria-checked', 'false')
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: 'Namga chidamli (IP44)' }))
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(api.addMyMaterial).toHaveBeenCalledWith(null, {
      category: 'rozetka', name: 'Atlas', priceUzs: 45000, smeta_key: 'rozetka_ip44',
    }))
  })

  it('adds a cable per metre by its section, sending no smeta_key', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'kabel' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    fireEvent.click(screen.getByRole('button', { name: 'Kabel' }))
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'VVG 3×6' } })
    fireEvent.change(screen.getByLabelText("Bir metr narxi, so'm"), { target: { value: '18000' } })
    fireEvent.click(screen.getByRole('radio', { name: '3×6 mm²' }))
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.addMyMaterial).toHaveBeenCalledWith(null, {
      category: 'kabel', name: 'VVG 3×6', priceUzs: 18000, cable_mm2: 6,
    }))
  })

  it('adds a towel rail: kind and a Studio size, both required', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'sochiq_quritgich' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sochiq quritgich' }))
    const save = screen.getByRole('button', { name: 'Saqlash' })
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Terminus' } })
    fireEvent.change(screen.getByLabelText("Bir dona narxi, so'm"), { target: { value: '900000' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Elektr' }))
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: '500×800 mm' }))
    fireEvent.click(screen.getByRole('radio', { name: '#C9CDD2' }))
    fireEvent.click(save)
    await waitFor(() => expect(api.addMyMaterial).toHaveBeenCalledWith(null, {
      category: 'sochiq_quritgich', name: 'Terminus', priceUzs: 900000, smeta_key: 'sochiq_quritgich_el', width_mm: 500, height_mm: 800, color_hex: '#C9CDD2',
    }))
  })

  it('edits a water heater: only the changed tank size is sent', async () => {
    api.listMyMaterials.mockResolvedValue([row({
      id: 'h1', category: 'boyler', unit: 'dona', name: 'Ariston', status: 'approved', price_uzs: 2500000, image_url: null,
      finish: null, tile_w_mm: null, tile_h_mm: null, surface: null, smeta_key: 'boyler', volume_l: 80, brand: 'Ariston',
    })])
    api.updateMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'boyler' }))
    renderIt()
    expect(await screen.findByText('80 L · Ariston')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tahrirlash' }))
    expect(await screen.findByLabelText('Hajmi, litr')).toHaveValue(80)
    fireEvent.change(screen.getByLabelText('Hajmi, litr'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyMaterial).toHaveBeenCalledWith('h1', { volume_l: 100 }, null))
  })

  it('adds a radiator: sections for bimetal, size once it turns to a steel panel', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'radiator' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    expect(screen.getByRole('heading', { name: 'Isitish' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Radiator' }))
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Purmo 22' } })
    fireEvent.change(screen.getByLabelText("Bir dona narxi, so'm"), { target: { value: '1500000' } })
    expect(screen.queryByLabelText('Seksiyalar soni')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Bimetall' }))
    fireEvent.change(screen.getByLabelText('Seksiyalar soni'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('radio', { name: "Po'lat panel" }))
    expect(screen.queryByLabelText('Seksiyalar soni')).not.toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'Saqlash' })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Eni, mm'), { target: { value: '800' } })
    fireEvent.change(screen.getByLabelText('Balandligi, mm'), { target: { value: '500' } })
    fireEvent.click(save)
    await waitFor(() => expect(api.addMyMaterial).toHaveBeenCalledWith(null, {
      category: 'radiator', name: 'Purmo 22', priceUzs: 1500000, body_material: 'steel', width_mm: 800, height_mm: 500,
    }))
  })

  it('edits a skirting board: only the changed height is sent', async () => {
    api.listMyMaterials.mockResolvedValue([row({
      id: 'p1', category: 'plintus', unit: 'dona', name: 'MDF 80', status: 'approved', price_uzs: 45000, image_url: null,
      finish: null, tile_w_mm: null, tile_h_mm: null, surface: null, body_material: 'mdf', height_mm: 80, width_mm: 16, pack_qty: 2.5, pack_unit: 'm',
    })])
    api.updateMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'plintus' }))
    renderIt()
    expect(await screen.findByText("45 000 so'm/dona")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tahrirlash' }))
    expect(await screen.findByLabelText('Balandligi, mm')).toHaveValue(80)
    fireEvent.change(screen.getByLabelText('Balandligi, mm'), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }))
    await waitFor(() => expect(api.updateMyMaterial).toHaveBeenCalledWith('p1', { height_mm: 100 }, null))
  })

  it('adds a litre primer: unit picked first, then its use per m² is required', async () => {
    api.listMyMaterials.mockResolvedValue([])
    api.addMyMaterial.mockResolvedValue(row({ status: 'pending', category: 'grunt' }))
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    expect(screen.getByRole('heading', { name: 'Qurilish materiallari' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Grunt' }))
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Ceresit CT 17' } })
    fireEvent.change(screen.getByLabelText("Qadoq narxi, so'm"), { target: { value: '180000' } })
    expect(screen.queryByLabelText('Qadoq hajmi, kg')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'litr' }))
    fireEvent.change(screen.getByLabelText('Qadoq hajmi, l'), { target: { value: '10' } })
    const save = screen.getByRole('button', { name: 'Saqlash' })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('1 m² ga sarf, l'), { target: { value: '0.1' } })
    fireEvent.click(save)
    await waitFor(() => expect(api.addMyMaterial).toHaveBeenCalledWith(null, {
      category: 'grunt', name: 'Ceresit CT 17', priceUzs: 180000, pack_unit: 'litr', pack_qty: 10, consumption_m2: 0.1,
    }))
  })

  it('a paint named as an enamel says the Studio leaves it out of the wall paints', async () => {
    api.listMyMaterials.mockResolvedValue([])
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: '+ Yangi mahsulot' }))
    fireEvent.click(screen.getByRole('button', { name: "Bo'yoq" }))
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Oq interyer bo\'yog\'i' } })
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Nomi'), { target: { value: 'Emal ПФ-115 oq' } })
    expect(screen.getByRole('note')).toHaveTextContent('ПФ-115')
  })
})
