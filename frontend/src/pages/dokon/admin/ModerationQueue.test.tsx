import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ModerationQueue } from './ModerationQueue'

const api = vi.hoisted(() => ({
  getPendingQueue: vi.fn(),
  approvePending: vi.fn(),
  rejectPending: vi.fn(),
}))
vi.mock('@/lib/api', () => ({
  getPendingQueue: (...a: unknown[]) => api.getPendingQueue(...a),
  approvePending: (...a: unknown[]) => api.approvePending(...a),
  rejectPending: (...a: unknown[]) => api.rejectPending(...a),
}))

const usta = {
  id: 'u1', name: 'Aziz usta', category: 'elektrik', district: 'Chilonzor', phone: '+998901234567',
  telegram: null, price_min: 100000, price_max: 300000, status: 'pending', moderation_note: null,
  owner_user_id: 'o1', created_at: '2026-10-05T10:00:00Z',
}

function renderQueue() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ModerationQueue onError={() => {}} />
    </QueryClientProvider>,
  )
}

beforeEach(() => Object.values(api).forEach((f) => f.mockReset()))

describe('admin moderation queue — craftsman applications', () => {
  it('lists a pending usta with their trade and contact, and approves them', async () => {
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], ustalar: [usta] })
    api.approvePending.mockResolvedValue(undefined)
    renderQueue()

    expect(await screen.findByText('Aziz usta')).toBeInTheDocument()
    expect(screen.getByText(/Usta arizasi · Elektrik · Chilonzor · \+998901234567/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Tasdiqlash' }))
    await waitFor(() => expect(api.approvePending).toHaveBeenCalledWith('ustalar', 'u1'))
  })

  it('rejects a usta only with a reason', async () => {
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], ustalar: [usta] })
    api.rejectPending.mockResolvedValue(undefined)
    renderQueue()

    fireEvent.click(await screen.findByRole('button', { name: 'Rad etish' }))
    fireEvent.change(screen.getByPlaceholderText(/Model sifati past/), { target: { value: 'Telefon noto\'g\'ri' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Rad etish' }).at(-1)!)

    await waitFor(() => expect(api.rejectPending).toHaveBeenCalledWith('ustalar', 'u1', "Telefon noto'g'ri"))
  })

  it('still works against a server that does not send ustalar', async () => {
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [] })
    renderQueue()
    await waitFor(() => expect(api.getPendingQueue).toHaveBeenCalled())
    expect(screen.queryByText(/Ko'rib chiqishni kutmoqda/)).toBeNull()
  })
})

const wp = {
  id: 'w1', name: 'Klassik gul', kind: 'oboy', store_id: 's1', store_name: 'MAFF', price_uzs: 120000,
  width_cm: 106, total_length_m: 10, height_cm: null, url: 'https://x/w1.jpg', status: 'pending', moderation_note: null,
}

describe('admin moderation queue — shop wallpapers', () => {
  it('shows a wallpaper card and approves it', async () => {
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], ustalar: [], wallpapers: [wp] })
    api.approvePending.mockResolvedValue(undefined)
    const { container } = renderQueue()

    expect(await screen.findByText('Klassik gul')).toBeInTheDocument()
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://x/w1.jpg')
    expect(screen.getByText(/MAFF/)).toBeInTheDocument()
    expect(screen.getByText(/120/)).toBeInTheDocument()
    expect(screen.getByText(/106 sm × 10 m/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Tasdiqlash' }))
    await waitFor(() => expect(api.approvePending).toHaveBeenCalledWith('wallpapers', 'w1'))
  })

  it('rejects a wallpaper with a reason', async () => {
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], ustalar: [], wallpapers: [wp] })
    api.rejectPending.mockResolvedValue(undefined)
    renderQueue()

    fireEvent.click(await screen.findByRole('button', { name: 'Rad etish' }))
    fireEvent.change(screen.getByPlaceholderText(/Model sifati past/), { target: { value: 'Xira' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Rad etish' }).at(-1)!)
    await waitFor(() => expect(api.rejectPending).toHaveBeenCalledWith('wallpapers', 'w1', 'Xira'))
  })
})

describe('admin moderation queue — after a decision', () => {
  it('reloads the queue, so an approved shop leaves it without a page reload', async () => {
    const shop = { id: 's1', name: 'QA Mebel', district: null, phone: null, status: 'pending', created_at: '' }
    api.getPendingQueue
      .mockResolvedValueOnce({ stores: [shop], furniture: [], ustalar: [] })
      .mockResolvedValue({ stores: [], furniture: [], ustalar: [] })
    api.approvePending.mockResolvedValue('')
    renderQueue()

    fireEvent.click(await screen.findByRole('button', { name: 'Tasdiqlash' }))

    await waitFor(() => expect(screen.queryByText('QA Mebel')).not.toBeInTheDocument())
    expect(api.getPendingQueue).toHaveBeenCalledTimes(2)
  })
})

describe('admin moderation queue — wallpaper library refresh', () => {
  it('invalidates the admin wallpaper library after approving a wallpaper', async () => {
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], ustalar: [], wallpapers: [wp] })
    api.approvePending.mockResolvedValue(undefined)
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const spy = vi.spyOn(qc, 'invalidateQueries')
    render(<QueryClientProvider client={qc}><ModerationQueue onError={() => {}} /></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Tasdiqlash' }))
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['wallpapers'] }))
  })

  it('invalidates the admin wallpaper library after rejecting a wallpaper', async () => {
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], ustalar: [], wallpapers: [wp] })
    api.rejectPending.mockResolvedValue(undefined)
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const spy = vi.spyOn(qc, 'invalidateQueries')
    render(<QueryClientProvider client={qc}><ModerationQueue onError={() => {}} /></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Rad etish' }))
    fireEvent.change(screen.getByPlaceholderText(/Model sifati past/), { target: { value: 'Xira' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Rad etish' }).at(-1)!)
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['wallpapers'] }))
  })
})

describe('admin moderation queue — shop tile and parquet (2026-12-12)', () => {
  const tile = {
    id: 'mt1', category: 'plitka', name: 'Kafel Oq', price_uzs: 150000, image_url: 'https://x/t.webp',
    status: 'pending', moderation_note: null, finish: 'glossy', tile_w_mm: 600, tile_h_mm: 600, surface: 'pol',
    thickness_mm: null, created_at: '2026-12-12T10:00:00Z', store_id: 's1', store_name: 'Kafel Uy',
  }
  const board = {
    ...tile, id: 'mb1', category: 'laminat', name: 'Laminat Dub', finish: null, tile_w_mm: null,
    tile_h_mm: null, surface: null, thickness_mm: 8,
  }

  it('shows a pending tile with its finish, size and surface, and approves it as a material', async () => {
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], materials: [tile] })
    api.approvePending.mockResolvedValue(undefined)
    renderQueue()
    expect(await screen.findByText('Kafel Oq')).toBeInTheDocument()
    const line = screen.getByText(/Kafel Uy · Kafel/)
    expect(line.textContent).toContain('Glyanets')
    expect(line.textContent).toContain('60×60')
    expect(line.textContent).toContain('Pol')
    fireEvent.click(screen.getByRole('button', { name: 'Tasdiqlash' }))
    await waitFor(() => expect(api.approvePending).toHaveBeenCalledWith('materials', 'mt1'))
  })

  it('shows a laminate with its thickness', async () => {
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], materials: [board] })
    renderQueue()
    const line = await screen.findByText(/Kafel Uy · Laminat/)
    expect(line.textContent).toContain('8 mm')
  })

  it("shows a shop's paint with its colour, finish, brand, can and price per can (2026-12-14)", async () => {
    const paint = {
      ...tile, id: 'mp1', category: 'boyoq', name: 'Interyer oq', price_uzs: 99000, image_url: null,
      finish: 'satin', tile_w_mm: null, tile_h_mm: null, surface: null, color_hex: '#F5F0E8',
      pack_qty: 14, pack_unit: 'kg', coverage_m2: 6, brand: 'Polisan', unit: 'dona',
    }
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], materials: [paint] })
    renderQueue()
    const line = await screen.findByText(/Kafel Uy · Bo'yoq/)
    for (const part of ['Polisan', '#F5F0E8', 'Yarim mat', '14 kg', '6 m²/kg', "99 000 so'm/banka"]) {
      expect(line.textContent?.replace(/\u00a0|\u202f/g, ' ')).toContain(part)
    }
  })

  it("shows a shop's door and window with size, kind and price per piece (2026-12-14)", async () => {
    const base = { ...tile, finish: null, tile_w_mm: null, tile_h_mm: null, surface: null, unit: 'dona' }
    const door = { ...base, id: 'md1', category: 'eshik', name: 'MDF eshik', price_uzs: 1450000, width_mm: 800,
      height_mm: 2000, door_kind: 'sliding', door_use: 'kirish', brand: 'Porta' }
    const win = { ...base, id: 'mw1', category: 'deraza', name: 'PVX deraza', price_uzs: 2100000, width_mm: 1200,
      height_mm: 1400, window_opening: 'tilt_turn', frame_material: 'pvc', glazing: 2 }
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], materials: [door, win] })
    renderQueue()
    const doorLine = await screen.findByText(/Kafel Uy · Eshik/)
    for (const part of ['Porta', '800×2000 mm', "Ko'chma", 'Kirish', "1 450 000 so'm/dona"]) {
      expect(doorLine.textContent?.replace(/\u00a0|\u202f/g, ' ')).toContain(part)
    }
    const winLine = screen.getByText(/Kafel Uy · Deraza/)
    for (const part of ['1200×1400 mm', 'Burilib-qayriladigan', 'PVX', '2 qavat oyna', "2 100 000 so'm/dona"]) {
      expect(winLine.textContent?.replace(/\u00a0|\u202f/g, ' ')).toContain(part)
    }
  })

  it("shows a shop's ceiling materials with what one unit is and its price (2026-12-14)", async () => {
    const base = { ...tile, finish: null, tile_w_mm: null, tile_h_mm: null, surface: null, unit: 'dona' }
    const film = { ...base, id: 'mf1', category: 'natyajnoy', name: 'MSD oq', price_uzs: 38000, unit: 'm2',
      finish: 'glossy', color_hex: '#FFFFFF', brand: 'MSD' }
    const board = { ...base, id: 'mg1', category: 'gipsokarton', name: 'Knauf GKL', price_uzs: 96000,
      width_mm: 1200, height_mm: 2500, thickness_mm: 12.5, pack_qty: 3, pack_unit: 'm2' }
    const cornice = { ...base, id: 'mc1', category: 'galtel', name: 'P-50', price_uzs: 11000, pack_qty: 2,
      pack_unit: 'm', color_hex: '#F5F5F0' }
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], materials: [film, board, cornice] })
    renderQueue()
    const clean = (el: HTMLElement) => el.textContent?.replace(/\u00a0|\u202f/g, ' ')
    const filmLine = await screen.findByText(/Kafel Uy · Natyajnoy plyonka/)
    for (const part of ['MSD', '#FFFFFF', 'Yaltiroq', "38 000 so'm/m²"]) expect(clean(filmLine)).toContain(part)
    const boardLine = screen.getByText(/Kafel Uy · Gipsokarton/)
    for (const part of ['1200×2500 mm', '12.5 mm', "96 000 so'm/list"]) expect(clean(boardLine)).toContain(part)
    const corniceLine = screen.getByText(/Kafel Uy · Galtel/)
    for (const part of ['2 m', '#F5F5F0', "11 000 so'm/dona"]) expect(clean(corniceLine)).toContain(part)
  })

  it("shows a shop's electrical products with their variant, section or modules (2026-12-14)", async () => {
    const base = { ...tile, finish: null, tile_w_mm: null, tile_h_mm: null, surface: null, unit: 'dona' }
    const socket = { ...base, id: 'me1', category: 'rozetka', name: 'Atlas', price_uzs: 38000, smeta_key: 'rozetka_2',
      color_hex: '#FFFFFF', brand: 'Schneider' }
    const cable = { ...base, id: 'me2', category: 'kabel', name: 'VVG', price_uzs: 9500, unit: 'm', smeta_key: 'kabel',
      cable_mm2: 2.5 }
    const panel = { ...base, id: 'me3', category: 'shchit', name: 'Mistral', price_uzs: 410000, smeta_key: 'shchit',
      panel_modules: 12 }
    const lamp = { ...base, id: 'me4', category: 'chiroq', name: 'Loft', price_uzs: 320000, smeta_key: 'light:pendant' }
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], materials: [socket, cable, panel, lamp] })
    renderQueue()
    const clean = (el: HTMLElement) => el.textContent?.replace(/\u00a0|\u202f/g, ' ')
    const socketLine = await screen.findByText(/Kafel Uy · Rozetka/)
    for (const part of ['Schneider', '#FFFFFF', "38 000 so'm/dona"]) expect(clean(socketLine)).toContain(part)
    const cableLine = screen.getByText(/Kafel Uy · Kabel/)
    for (const part of ['3×2.5 mm²', "9 500 so'm/m"]) expect(clean(cableLine)).toContain(part)
    expect(clean(screen.getByText(/Kafel Uy · Elektr shchiti/))).toContain('12 modul')
    expect(clean(screen.getByText(/Kafel Uy · Chiroq/))).toContain('Osma chiroq')
  })

  it("shows a shop's plumbing parts with their variant, size or tank (2026-12-14)", async () => {
    const base = { ...tile, finish: null, tile_w_mm: null, tile_h_mm: null, surface: null, unit: 'dona' }
    const mixer = { ...base, id: 'mp1', category: 'smesitel', name: 'Eurosmart', price_uzs: 850000,
      smeta_key: 'smesitel_oshxona', color_hex: '#C9CDD2', brand: 'Grohe' }
    const rail = { ...base, id: 'mp2', category: 'sochiq_quritgich', name: 'Foxtrot', price_uzs: 1200000,
      smeta_key: 'sochiq_quritgich_el', width_mm: 500, height_mm: 800 }
    const heater = { ...base, id: 'mp3', category: 'boyler', name: 'Pro1', price_uzs: 2400000, smeta_key: 'boyler', volume_l: 80 }
    const part = { ...base, id: 'mp4', category: 'santex_qism', name: 'Valtec', price_uzs: 180000, smeta_key: 'reduktor' }
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], materials: [mixer, rail, heater, part] })
    renderQueue()
    const clean = (el: HTMLElement) => el.textContent?.replace(/\u00a0|\u202f/g, ' ')
    const mixerLine = await screen.findByText(/Kafel Uy · Smesitel/)
    for (const part of ['Oshxona smesiteli', 'Grohe', '#C9CDD2', "850 000 so'm/dona"]) expect(clean(mixerLine)).toContain(part)
    const railLine = screen.getByText(/Kafel Uy · Sochiq quritgich/)
    for (const part of ['Elektr sochiq quritgich', '500×800 mm']) expect(clean(railLine)).toContain(part)
    expect(clean(screen.getByText(/Kafel Uy · Boyler/))).toContain('80 l')
    expect(clean(screen.getByText(/Kafel Uy · Santexnika qismi/))).toContain('Bosim reduktori')
  })

  it("shows a shop's plinths and radiators with body, size, sections and heat (2026-12-14)", async () => {
    const base = { ...tile, finish: null, tile_w_mm: null, tile_h_mm: null, surface: null, unit: 'dona' }
    const plinth = { ...base, id: 'pr1', category: 'plintus', name: 'Deconika', price_uzs: 38000, smeta_key: 'plintus',
      body_material: 'pvc', height_mm: 85, width_mm: 22, pack_qty: 2.5, pack_unit: 'm', color_hex: '#5A3E2B' }
    const bimetal = { ...base, id: 'pr2', category: 'radiator', name: 'Rifar', price_uzs: 1150000, smeta_key: 'radiator',
      body_material: 'bimetal', sections: 10, heat_w: 2040 }
    const panel = { ...base, id: 'pr3', category: 'radiator', name: 'Kermi', price_uzs: 1900000, smeta_key: 'radiator',
      body_material: 'steel', width_mm: 800, height_mm: 500 }
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], materials: [plinth, bimetal, panel] })
    renderQueue()
    const clean = (el: HTMLElement) => el.textContent?.replace(/\u00a0|\u202f/g, ' ')
    const plinthLine = await screen.findByText(/Kafel Uy · Plintus/)
    for (const part of ['PVX', '85×22 mm', '2.5 m', '#5A3E2B', "38 000 so'm/dona"]) expect(clean(plinthLine)).toContain(part)
    const [rifar, kermi] = screen.getAllByText(/Kafel Uy · Radiator/)
    for (const part of ['Bimetall', '10 seksiya', '2040 Vt']) expect(clean(rifar)).toContain(part)
    for (const part of ["Po'lat panel", '800×500 mm']) expect(clean(kermi)).toContain(part)
  })

  it("shows a shop's building materials with pack, consumption and price per unit (2026-12-14)", async () => {
    const base = { ...tile, finish: null, tile_w_mm: null, tile_h_mm: null, surface: null }
    const plaster = { ...base, id: 'bm1', category: 'suvoq', name: 'Rotband', price_uzs: 95000, smeta_key: 'suvoq',
      unit: 'qop', pack_qty: 30, pack_unit: 'kg', consumption_m2: 8.5, brand: 'Knauf' }
    const glass = { ...base, id: 'bm2', category: 'skinali', name: 'Skinali', price_uzs: 450000, smeta_key: 'skinali',
      unit: 'm2', color_hex: '#1F1F1F' }
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], materials: [plaster, glass] })
    renderQueue()
    const clean = (el: HTMLElement) => el.textContent?.replace(/\u00a0|\u202f/g, ' ')
    const plasterLine = await screen.findByText(/Kafel Uy · Suvoq/)
    for (const part of ['Knauf', '30 kg', '8.5 kg/m²', "95 000 so'm/qop"]) expect(clean(plasterLine)).toContain(part)
    const glassLine = screen.getByText(/Kafel Uy · Skinali/)
    for (const part of ['#1F1F1F', "450 000 so'm/m²"]) expect(clean(glassLine)).toContain(part)
  })

  it('still works against a server that does not send materials', async () => {
    api.getPendingQueue.mockResolvedValue({ stores: [], furniture: [], ustalar: [usta] })
    renderQueue()
    expect(await screen.findByText('Aziz usta')).toBeInTheDocument()
  })
})

it("filters pending reviews by kind and by name and clears both", async () => {
  api.getPendingQueue.mockResolvedValue({stores:[],furniture:[],ustalar:[usta],wallpapers:[wp]})
  renderQueue()
  await screen.findByText("Aziz usta")
  fireEvent.click(screen.getByRole("button", {name: /Oboylar/}))
  expect(screen.queryByText("Aziz usta")).toBeNull()
  expect(screen.getByText(wp.name)).toBeTruthy()
  fireEvent.change(screen.getByRole("searchbox"), {target:{value:"not found"}})
  expect(screen.getByText("Natija topilmadi")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", {name:"Tozalash"}))
  expect(screen.getByText("Aziz usta")).toBeTruthy()
  expect(screen.getByText(wp.name)).toBeTruthy()
})

it("distinguishes a failed request from a completed queue and retries", async () => {
  api.getPendingQueue.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({stores:[],furniture:[]})
  renderQueue()
  fireEvent.click(await screen.findByRole("button", {name:/Qayta urinish/}))
  expect(await screen.findByText("Barcha arizalar ko‘rib chiqilgan")).toBeTruthy()
})
