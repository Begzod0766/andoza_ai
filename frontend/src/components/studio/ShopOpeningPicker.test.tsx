/**
 * «Do'kondan tanlang» on a held door or window (seller catalogue step 2, 2026-12-14): the shops'
 * approved doors (or windows) that fit the opening, each with its shop and price per piece; a
 * pick stores the product and its photo on the opening; «Olib tashlash» clears it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import { ShopOpeningPicker } from './ShopOpeningPicker'

const door = (id: string, w: number, h: number, price: number) => ({
  id, store_id: 's1', category: 'eshik', name_uz: `Eshik ${id}`, unit: 'dona', price_uzs: price, color_hex: null,
  texture_key: `materials/${id}.webp`, texture_url: `/media/materials/${id}.webp`, pbr_roughness: 0.5,
  width_mm: w, height_mm: h, door_kind: 'hinged', door_use: 'ichki', store_name: 'Eshik Mart',
})
const getMaterials = vi.fn()
vi.mock('@/lib/api', () => ({ getMaterials: (...a: unknown[]) => getMaterials(...a) }))

function seed() {
  useRoomStore.getState().resetRoom()
  const g = useRoomStore.getState().geometry
  useRoomStore.setState({
    geometry: {
      ...g,
      walls: g.walls.map((w) => w.id === 'B'
        ? { ...w, elements: [{ id: 'd1', type: 'eshik' as const, width: 900, height: 2100, sill_height: 0, position: 300 }] }
        : w.id === 'C'
          ? { ...w, elements: [{ id: 'w1', type: 'deraza' as const, width: 1200, height: 1400, sill_height: 900, position: 300 }] }
          : w),
    },
  })
}
const el = (wallId: string, id: string) =>
  useRoomStore.getState().geometry.walls.find((w) => w.id === wallId)!.elements.find((e) => e.id === id)!

function renderPicker(wallId = 'B', elId = 'd1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><ShopOpeningPicker wallId={wallId} el={el(wallId, elId)} /></QueryClientProvider>)
}

beforeEach(() => {
  seed()
  getMaterials.mockReset()
  getMaterials.mockResolvedValue([door('a', 900, 2000, 1_450_000), door('far', 600, 2000, 900_000)])
})

describe('ShopOpeningPicker', () => {
  it('asks for the shops\' doors and lists only those that fit, with shop and price', async () => {
    renderPicker()
    await screen.findByText('Eshik a')
    expect(getMaterials).toHaveBeenCalledWith(expect.objectContaining({ category: 'eshik' }))
    expect(screen.queryByText('Eshik far')).toBeNull()
    expect(screen.getByText(/Eshik Mart/)).toBeTruthy()
    expect(screen.getByText(/1.450.000/)).toBeTruthy()
    expect(screen.getByText(/900×2000 mm/)).toBeTruthy()
  })

  it('a window asks for windows', async () => {
    getMaterials.mockResolvedValue([])
    renderPicker('C', 'w1')
    await waitFor(() => expect(getMaterials).toHaveBeenCalledWith(expect.objectContaining({ category: 'deraza' })))
    expect(await screen.findByText(/Bu o'lchamga do'konda deraza yo'q/)).toBeTruthy()
  })

  it('picking one stores it with its photo; «Olib tashlash» clears it', async () => {
    const { rerender } = renderPicker()
    fireEvent.click(await screen.findByText('Eshik a'))
    expect([el('B', 'd1').shopMaterialId, el('B', 'd1').shopPhotoUrl]).toEqual(['a', '/media/materials/a.webp'])
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    rerender(<QueryClientProvider client={client}><ShopOpeningPicker wallId="B" el={el('B', 'd1')} /></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Olib tashlash' }))
    expect(el('B', 'd1').shopMaterialId).toBeUndefined()
  })
})

it('selects a seller GLB on the existing door, clears the photo, saves and restores the model ID', async () => {
  const { DoorModelPicker } = await import('./DoorModelPicker')
  const { apiGeometryToStoreGeometry, storeGeometryToApiGeometry } = await import('@/lib/apiRoomGeometry')
  const id = '44444444-1111-4747-9999-000000000001'
  const item = { id, category: 'eshik', store_id: 'shop', store_name: 'Mart', name_uz: 'Eshik GLB',
    glb_url: '/door.glb', placement: 'devor' as const, room_type: null, price_uzs: 1200000, thumbnail_url: null, footprint_w: 90, footprint_d: 5 }
  useRoomStore.getState().setCatalogFurniture([item, { ...item, id: 'other', category: 'divan' }])
  useRoomStore.getState().updateElement('B', 'd1', { shopMaterialId: 'photo', shopPhotoUrl: '/photo.jpg' })
  const view = render(<DoorModelPicker wallId="B" el={el('B','d1')} />)
  fireEvent.click(screen.getByRole('button', { name: /Eshik GLB/ }))
  expect(el('B','d1').shopMaterialId).toBeUndefined()
  const saved = storeGeometryToApiGeometry(useRoomStore.getState().geometry)
  const restored = apiGeometryToStoreGeometry(saved)!
  expect(restored.walls.find(w => w.id === 'B')!.elements[0]).toMatchObject({ styleId: 'glb:' + id, width: 900 })
  view.unmount()
  useRoomStore.getState().setCatalogFurniture([])
})
