import { describe, expect, it } from 'vitest'
import type { Material } from '@/lib/api/materials'
import {
  SHOP_FIT_MM, fitsOpening, shopOpeningCategory, shopOpeningChoices, shopPickPatch, clearShopPick,
} from './shopOpenings'

const mat = (id: string, w: number | null, h: number | null, extra: Partial<Material> = {}): Material => ({
  id, store_id: 's1', category: 'eshik', name_uz: id, unit: 'dona', price_uzs: 1_000_000, color_hex: null,
  texture_key: null, pbr_roughness: 0.5, width_mm: w, height_mm: h, texture_url: `/media/materials/${id}.webp`,
  image_url: `/media/materials/${id}.webp`, ...extra,
})

describe('shopOpenings', () => {
  it('a door takes doors; a window and a balcony door take windows', () => {
    expect(shopOpeningCategory('eshik')).toBe('eshik')
    expect(shopOpeningCategory('deraza')).toBe('deraza')
    expect(shopOpeningCategory('balkon')).toBe('deraza')
  })

  it('fits within 100 mm each way', () => {
    expect(SHOP_FIT_MM).toBe(100)
    const el = { width: 900, height: 2100 }
    expect(fitsOpening(mat('a', 800, 2000), el)).toBe(true)
    expect(fitsOpening(mat('b', 1000, 2200), el)).toBe(true)
    expect(fitsOpening(mat('c', 790, 2100), el)).toBe(false)
    expect(fitsOpening(mat('d', 900, 1990), el)).toBe(false)
    expect(fitsOpening(mat('e', null, null), el)).toBe(false)
  })

  it('lists the fitting products closest first, and keeps the current pick', () => {
    const el = { width: 900, height: 2100, shopMaterialId: 'far' }
    const list = [mat('near2', 850, 2050), mat('far', 1500, 2100), mat('exact', 900, 2100), mat('nosize', null, null),
      mat('near1', 900, 2050)]
    expect(shopOpeningChoices(list, el).map((m) => m.id)).toEqual(['far', 'exact', 'near1', 'near2'])
    expect(shopOpeningChoices(list, { width: 900, height: 2100 }).map((m) => m.id)).toEqual(['exact', 'near1', 'near2'])
  })

  it('a pick carries the product id and its photo; clearing drops both', () => {
    expect(shopPickPatch(mat('x', 900, 2100))).toEqual({ shopMaterialId: 'x', shopPhotoUrl: '/media/materials/x.webp' })
    expect(shopPickPatch(mat('y', 900, 2100, { texture_url: null, image_url: 'https://cdn/y.jpg' })))
      .toEqual({ shopMaterialId: 'y', shopPhotoUrl: 'https://cdn/y.jpg' })
    expect(clearShopPick()).toEqual({ shopMaterialId: undefined, shopPhotoUrl: undefined })
  })
})

describe('a shop pick on the wire and in the store', () => {
  it('round-trips through the API geometry, and an opening with none sends none', async () => {
    const { apiGeometryToStoreGeometry, storeGeometryToApiGeometry } = await import('@/lib/apiRoomGeometry')
    const api = {
      walls: ['A', 'B', 'C', 'D'].map((id, i) => ({
        id, length: i % 2 ? 3 : 4,
        elements: id === 'A'
          ? [{ type: 'eshik', width: 0.9, height: 2.1, position: 0.5, shop_material_id: 'm1', shop_photo_url: '/media/materials/m1.webp' },
             { type: 'deraza', width: 1.2, height: 1.4, sill_height: 0.9, position: 0.2 }]
          : [],
      })),
    }
    const store = apiGeometryToStoreGeometry(api)!
    const [door, win] = store.walls[0].elements
    expect([door.shopMaterialId, door.shopPhotoUrl]).toEqual(['m1', '/media/materials/m1.webp'])
    expect(win.shopMaterialId).toBeUndefined()
    const [outDoor, outWin] = storeGeometryToApiGeometry(store).walls[0].elements
    expect([outDoor.shop_material_id, outDoor.shop_photo_url]).toEqual(['m1', '/media/materials/m1.webp'])
    expect('shop_material_id' in outWin || 'shop_photo_url' in outWin).toBe(false)
  })

  it('picking a built-in style clears the shop pick; other edits keep it', async () => {
    const { useRoomStore } = await import('@/store/roomStore')
    useRoomStore.getState().resetRoom()
    const g = useRoomStore.getState().geometry
    useRoomStore.setState({
      geometry: {
        ...g,
        walls: g.walls.map((w) => w.id === 'B'
          ? { ...w, elements: [{ id: 'd1', type: 'eshik' as const, width: 900, height: 2100, sill_height: 0, position: 300,
              shopMaterialId: 'm1', shopPhotoUrl: '/p.webp' }] }
          : w),
      },
    })
    const el = () => useRoomStore.getState().geometry.walls.find((w) => w.id === 'B')!.elements[0]
    useRoomStore.getState().updateElement('B', 'd1', { width: 800 })
    expect(el().shopMaterialId).toBe('m1')
    useRoomStore.getState().updateElement('B', 'd1', { styleId: 'p005' })
    expect([el().styleId, el().shopMaterialId, el().shopPhotoUrl]).toEqual(['p005', undefined, undefined])
  })
})

describe('leafPhotoSpan', () => {
  it('one leaf shows the whole photo; a pair splits it, each back face mirrored', async () => {
    const { leafPhotoSpan } = await import('./shopOpenings')
    expect(leafPhotoSpan('leaf', 1)).toEqual([0, 1])
    expect(leafPhotoSpan('panel', -1)).toEqual([0, 1])
    expect(leafPhotoSpan('left', 1)).toEqual([0, 0.5])
    expect(leafPhotoSpan('right', 1)).toEqual([0.5, 1])
    // Seen from outside, the left leaf is on the right: it shows the photo's right half.
    expect(leafPhotoSpan('left', -1)).toEqual([0.5, 1])
    expect(leafPhotoSpan('right', -1)).toEqual([0, 0.5])
  })
})
