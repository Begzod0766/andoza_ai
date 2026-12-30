import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import { FloorSection } from './FloorSection'

// A seller's tile: a photo and a size (the shops' products of the floor's type).
const SELLER_TILE = {
  id: 'tile-1', store_id: 's1', category: 'plitka', name_uz: 'Sotuvchi kafeli', unit: 'm2', price_uzs: 150000,
  color_hex: null, texture_key: 'materials/t.jpg', texture_url: '/media/materials/t.jpg', pbr_roughness: 0.2,
  tile_w_mm: 300, tile_h_mm: 600,
}
const getMaterials = vi.fn().mockResolvedValue([SELLER_TILE])
vi.mock('@/lib/api', () => ({
  listWallpapers: vi.fn().mockResolvedValue([]), uploadWallpaper: vi.fn(),
  getMaterials: (...a: unknown[]) => getMaterials(...a),
}))
vi.mock('@/lib/shopSurfaceTexture', async (orig) => ({
  ...(await orig<typeof import('@/lib/shopSurfaceTexture')>()),
  loadImageAspect: vi.fn(async () => 2),
}))

function renderFloor(heatable = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><FloorSection onSetFloorType={() => {}} heatable={heatable} /></QueryClientProvider>)
}
// Only the floor-type buttons (the Naqsh and Plintus groups use the same selected style).
const TYPES = ['Parket', 'Kafel', 'Laminat', 'Beton']
const selected = () =>
  screen.getAllByRole('button').filter((b) => TYPES.includes(b.textContent ?? '') && b.className.includes('border-brand bg-brand/10'))

beforeEach(() => {
  useRoomStore.setState((s) => ({ designState: { ...s.designState, floorType: 'parquet', floorConfigured: false, floorTexture: null, floorPattern: null, heatedFloor: undefined, screed: undefined }, isDirty: false }))
})

describe('FloorSection: «Do\'kondan tanlang»', () => {
  it('is not offered before a floor type is picked', () => {
    renderFloor()
    expect(screen.queryByText("Do'kondan tanlang")).toBeNull()
  })

  it('offers the shops\' tiles of a tile floor, and picking one lays its photo and links it', async () => {
    useRoomStore.setState((s) => ({ surfaces: {}, designState: { ...s.designState, floorType: 'tile', floorConfigured: true } }))
    renderFloor()
    expect(screen.getByText("Do'kondan tanlang")).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('option', { name: /Sotuvchi kafeli/ }))
    await waitFor(() => expect(useRoomStore.getState().designState.floorPattern?.settings?.shopMaterialId).toBe('tile-1'))
    expect(getMaterials).toHaveBeenCalledWith(expect.objectContaining({ category: 'plitka' }))
    expect(useRoomStore.getState().surfaces.floor).toBe('tile-1')
    expect(screen.queryByText('Archa')).toBeNull()
    expect(screen.getByText('Kafel uzunligi')).toBeInTheDocument()
    expect(screen.getByText('Kafel eni')).toBeInTheDocument()
    expect(screen.getByText('Kafel teksturasi')).toBeInTheDocument()
    expect(screen.queryByText(/taxta/i)).toBeNull()
    fireEvent.click(screen.getByText('Kafelni terish'))
    fireEvent.click(screen.getByText('Siljitib'))
    expect(useRoomStore.getState().designState.floorPattern?.settings).toMatchObject({ plankWidthCm: 30, plankLengthCm: 60 })
    expect(useRoomStore.getState().designState.floorPattern?.settings?.textureUrl).toBe('/media/materials/t.jpg')
  })
})

describe('FloorSection', () => {
  it('shows no floor type as chosen before one was, and says so', () => {
    renderFloor()
    expect(selected()).toHaveLength(0)
    expect(screen.queryByText('Naqsh')).toBeNull()
    expect(screen.queryByText('Plintus')).toBeNull()
    expect(screen.getByLabelText('Polni tekislash (styajka)')).not.toBeVisible()
    fireEvent.click(screen.getByText('Polni tekislash'))
    expect(screen.getByLabelText('Polni tekislash (styajka)')).toBeVisible()
    expect(screen.getByText(/Pol hali tanlanmagan/)).toBeInTheDocument()
  })

  it('highlights the chosen type once the floor is configured, and drops the hint', () => {
    useRoomStore.setState((s) => ({ designState: { ...s.designState, floorType: 'parquet', floorConfigured: true } }))
    renderFloor()
    expect(selected()).toHaveLength(1)
    expect(selected()[0].textContent).toBe('Parket')
    expect(screen.queryByText(/Pol hali tanlanmagan/)).toBeNull()
  })

  // An electric heated floor (2026-11-18), in a bathroom or a kitchen, for the estimate.
  it('"heated floor" is off until ticked, in a room that can have it', () => {
    renderFloor(true)
    const box = screen.getByLabelText('Issiq pol (elektr mat)') as HTMLInputElement
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    expect(useRoomStore.getState().designState.heatedFloor).toBe(true)
    expect(useRoomStore.getState().isDirty).toBe(true)
  })
  it('a room that cannot have it shows no switch', () => {
    renderFloor()
    expect(screen.queryByLabelText('Issiq pol (elektr mat)')).toBeNull()
  })

  // A tiled bathroom draws and prices no skirting until one is added (#324): the panel must say so too (2026-11-18).
  it('a tiled bathroom with no skirting chosen: no profile marked, and the add button', () => {
    useRoomStore.setState((s) => ({ roomType: 'hammom', designState: { ...s.designState, floorType: 'tile', floorConfigured: true, skirting: undefined } }))
    renderFloor(true)
    expect(screen.getByRole('button', { name: "Plintusni qo'shish" })).toBeInTheDocument()
  })
  it('a living room with no skirting chosen still has the default board marked', () => {
    useRoomStore.setState((s) => ({ roomType: 'mehmonxona', designState: { ...s.designState, floorType: 'tile', floorConfigured: true, skirting: undefined } }))
    renderFloor()
    expect(screen.queryByRole('button', { name: "Plintusni qo'shish" })).toBeNull()
  })

  // A floor screed (2026-12-06, part C) for the estimate: 3-10 cm, 5 by default; off is null.
  it('"screed needed" is off at first; ticking it stores 5 cm, unticking stores null', () => {
    renderFloor()
    const box = screen.getByLabelText('Polni tekislash (styajka)') as HTMLInputElement
    expect(box.checked).toBe(false)
    expect(screen.queryByLabelText('Styajka qalinligi')).toBeNull()
    fireEvent.click(box)
    expect(useRoomStore.getState().designState.screed).toEqual({ thicknessMm: 50 })
    expect(screen.getByText('5 sm')).toBeInTheDocument()
    fireEvent.click(box)
    expect(useRoomStore.getState().designState.screed).toBeNull()
  })
  it('the thickness stays within 3-10 cm', () => {
    renderFloor()
    fireEvent.click(screen.getByLabelText('Polni tekislash (styajka)'))
    const range = screen.getByLabelText('Styajka qalinligi') as HTMLInputElement
    expect([range.min, range.max, range.value]).toEqual(['3', '10', '5'])
    fireEvent.change(range, { target: { value: '8' } })
    expect(useRoomStore.getState().designState.screed).toEqual({ thicknessMm: 80 })
    fireEvent.change(range, { target: { value: '15' } })
    expect(useRoomStore.getState().designState.screed!.thicknessMm).toBeLessThanOrEqual(100)
    fireEvent.change(range, { target: { value: '1' } })
    expect(useRoomStore.getState().designState.screed!.thicknessMm).toBeGreaterThanOrEqual(30)
  })
})
