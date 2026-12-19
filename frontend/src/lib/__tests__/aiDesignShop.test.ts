/**
 * AI design with the shop's own products (spec 2026-12-18): a shop wallpaper, floor and paint are put on
 * as the hand picks put them on, and an old plan still applies as before.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import type { RoomGeometry } from '@/store/roomStore'
import type { AiDesignPlan, AiShopFloor, AiShopWallpaper } from '@/lib/api'
import type { Material } from '@/lib/api/materials'
import { ALL_PARTS, applyDesignPlan, designRoomState, restoreDesign, snapshotDesign } from '../aiDesign'
import { wallpaperRepeatX } from '@/lib/shopSurfaceTexture'

vi.mock('@/lib/shopSurfaceTexture', async (orig) => ({
  ...(await orig<typeof import('@/lib/shopSurfaceTexture')>()),
  loadImageAspect: vi.fn(async () => 1),
}))

const geometry = (): RoomGeometry => ({
  walls: [{ id: 'A', length: 4000, elements: [] }, { id: 'B', length: 3000, elements: [] },
    { id: 'C', length: 4000, elements: [] }, { id: 'D', length: 3000, elements: [] }],
}) as RoomGeometry

const wallpaper: AiShopWallpaper = {
  type: 'shop_oboy', id: 'wp-1', name: 'Jakon', store_name: 'Oboy Market', price_uzs: 85_000,
  url: 'https://x/media/wallpapers/jakon.jpg', width_cm: 106, rapport_cm: null, colors: ['#a9c99a'], ai_pattern: 'geometric',
}

const tile = {
  id: 'fl-3', store_id: 's', category: 'plitka', name_uz: 'Oq Kafel', unit: 'm2', price_uzs: 120_000, color_hex: null,
  texture_key: 'materials/oq.jpg', pbr_roughness: 0.3, image_url: 'https://x/media/materials/oq.jpg',
  texture_url: 'https://x/media/materials/oq.jpg', tile_w_mm: 300, tile_h_mm: 600, finish: 'glossy',
} as unknown as Material

const floor: AiShopFloor = {
  type: 'shop_floor', id: 'fl-3', name: 'Oq Kafel', store_name: 'Pol Uyi', price_uzs: 120_000, unit: 'm2', category: 'plitka',
  floor_type: 'tile', image_url: tile.image_url ?? null, colors: ['#f2f2f0'], ai_pattern: 'tile_plain', material: tile,
  pattern: null, tint: null,
}

const plan = (over: Partial<AiDesignPlan> = {}): AiDesignPlan => ({
  title: 'Hammom', summary: 'x', warnings: [], walls: {}, floor: null, lights: [], furniture: [], ...over,
})

const prev = () => {
  const s = useRoomStore.getState()
  return { designState: s.designState, furniture: [], lights: [], surfaces: { A: 'old-paint', floor: 'old-floor', 'smeta:grunt': 'g' } }
}

beforeEach(() => {
  useRoomStore.setState({ geometry: geometry(), furniture: [], lights: [], surfaces: {} })
})

describe('designRoomState with shop products', () => {
  it('puts a shop wallpaper on every wall as the ring does: its URL, one picture per roll width', () => {
    const next = designRoomState(prev(), geometry(), plan({ walls: { main: wallpaper } }), ALL_PARTS, [])
    expect(next.designState.wallCoverings).toEqual({
      ALL: { kind: 'texture', url: wallpaper.url, color: '#ffffff', repeatX: wallpaperRepeatX(106), repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0 },
    })
    expect(next.applied.walls).toBe(true)
    // The estimate prices a shop wallpaper by its URL: no link is needed.
    expect(next.surfaces).toBeUndefined()
  })

  it('lays a shop floor at its own size and links it for the estimate', () => {
    const next = designRoomState(prev(), geometry(), plan({ floor }), ALL_PARTS, [])
    expect(next.designState.floorType).toBe('tile')
    expect(next.designState.floorConfigured).toBe(true)
    expect(next.designState.floorPattern?.settings).toMatchObject({ textureUrl: tile.texture_url, plankLengthCm: 60, plankWidthCm: 30, shopMaterialId: 'fl-3' })
    expect(next.surfaces).toEqual({ A: 'old-paint', floor: 'fl-3', 'smeta:grunt': 'g' })
  })

  it('links a shop paint for every wall, dropping the walls\' own links', () => {
    const next = designRoomState(prev(), geometry(), plan({ walls: { main: { type: 'paint', color: '#2e7d32', material_id: 'pt-green' } } }), ALL_PARTS, [])
    expect(next.designState.wallCoverings.ALL).toEqual({ kind: 'paint', color: '#2e7d32' })
    expect(next.surfaces).toEqual({ ALL: 'pt-green', floor: 'old-floor', 'smeta:grunt': 'g' })
  })

  it('an old plan (a colour, a procedural wallpaper, a floor type) leaves the links alone', () => {
    const old = plan({
      walls: { main: { type: 'oboy', pattern: 'gul', base_color: '#ffffff', accent_color: '#000000' } },
      floor: { type: 'parquet', pattern: 'herringbone', tint: '#3d2b1f' },
    })
    const next = designRoomState(prev(), geometry(), old, ALL_PARTS, [])
    expect(next.designState.wallCoverings.ALL).toEqual({ kind: 'oboy', patternId: 'gul', baseColor: '#ffffff', accentColor: '#000000' })
    expect(next.designState.floorType).toBe('parquet')
    expect(next.surfaces).toBeUndefined()
  })

  it('leaves the floor alone when the floor part is off', () => {
    const before = prev()
    const next = designRoomState(before, geometry(), plan({ floor }), { ...ALL_PARTS, floor: false }, [])
    expect(next.designState.floorType).toBe(before.designState.floorType)
    expect(next.surfaces).toBeUndefined()
  })
})

describe('applyDesignPlan with shop products', () => {
  it('writes the links into the store, and undo puts them back', async () => {
    useRoomStore.setState({ surfaces: { floor: 'old-floor' } })
    const snapshot = snapshotDesign()
    applyDesignPlan(plan({ walls: { main: wallpaper }, floor }), ALL_PARTS, [])
    await vi.waitFor(() => expect(useRoomStore.getState().surfaces.floor).toBe('fl-3'))
    expect(useRoomStore.getState().designState.wallCoverings.ALL).toMatchObject({ kind: 'texture', url: wallpaper.url })
    restoreDesign(snapshot)
    expect(useRoomStore.getState().surfaces).toEqual({ floor: 'old-floor' })
  })
})
