/**
 * A shop tile picked off the floor ring's «Kafel» (2026-12-17): one tap makes the floor tile, links the
 * product for the estimate (its own price) and lays its photo at its own size — whatever the floor was.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import type { Material } from '@/lib/api/materials'

vi.mock('@/lib/shopSurfaceTexture', async (orig) => ({
  ...(await orig<typeof import('@/lib/shopSurfaceTexture')>()),
  loadImageAspect: async () => 1,
}))

const { pickShopFloorTile } = await import('./applyFloorPick')

const tile: Material = {
  id: '13956124-7dac-4dfd-a64c-ab51ea3d1635', store_id: 's1', category: 'plitka', name_uz: 'Asl kafel',
  unit: 'm2', price_uzs: 95000, color_hex: null, texture_key: null, pbr_roughness: 0.2,
  texture_url: '/media/materials/asl.jpg', tile_w_mm: 300, tile_h_mm: 300, surface: 'pol',
}

describe('pickShopFloorTile', () => {
  beforeEach(() => {
    useRoomStore.setState({ roomType: 'mehmonxona', name: 'Mehmonxona' })
    useRoomStore.getState().setDesignState({ floorType: 'parquet', floorPattern: { id: 'chevron', settings: {} } as never })
    useRoomStore.getState().applySurface('floor', '')
  })

  it('turns a parquet floor to tile and lays the shop tile at 300×300 with its photo', async () => {
    useRoomStore.getState().setViewStage('suvoq')
    await pickShopFloorTile(tile)
    const s = useRoomStore.getState()
    expect(s.designState.floorType).toBe('tile')
    expect(s.designState.floorConfigured).toBe(true)
    // Linked: the estimate prices the floor at this product's price.
    expect(s.surfaces.floor).toBe(tile.id)
    const st = s.designState.floorPattern!.settings!
    expect(st.plankLengthCm).toBe(30)
    expect(st.plankWidthCm).toBe(30)
    expect(st.textureUrl).toBe('/media/materials/asl.jpg')
    expect(st.shopMaterialId).toBe(tile.id)
    // Shown: the view moves on to Pol, where the floor is drawn.
    expect(s.viewStage).toBe('pol')
  })
})
