/**
 * The shops' tiles on the floor's and the wall's «Kafel» rings (2026-12-17): a seller's 30×30 tile was
 * only in the Pol panel's list, which shows a tile only once the floor is already tile, so on a phone
 * nobody found it. After the four stock sizes now come the approved shop tiles that bring their own
 * face (a photo and a size), each with its photo, its size and its name; one tap lays it.
 */
import { describe, it, expect } from 'vitest'
import i18n from '@/i18n'
import { buildRadialItems } from './radialMenuItems'
import { SHOP_TILES_INLINE } from './ringShopTiles'
import { TILE_SIZES } from '@/lib/tileCatalog'
import type { Material } from '@/lib/api/materials'
import type { RadialItem } from '@/components/studio/SurfaceRadialMenu'
import type { RadialState } from './useSurfaceRadialMenu'

function tile(i: number, over: Partial<Material> = {}): Material {
  return {
    id: `t${i}`, store_id: 's1', category: 'plitka', name_uz: `Asl kafel ${i}`, unit: 'm2', price_uzs: 95000,
    color_hex: null, texture_key: null, pbr_roughness: 0.2,
    texture_url: `/media/materials/t${i}.jpg`, tile_w_mm: 300, tile_h_mm: 300, ...over,
  }
}

function harness(extra: Record<string, unknown> = {}) {
  const calls: unknown[][] = []
  const noop = () => {}
  return {
    calls,
    deps: {
      setSelectedWall: noop, setActivePhase: (p: string) => calls.push(['phase', p]),
      setShowPanel: (v: boolean) => calls.push(['panel', v]),
      createOpening: noop, placeElectrical: noop, placeLight: noop, setCornice: noop, setSkirting: noop,
      wallpapers: [], applyWallpaper: noop, applyWallColor: noop, applyWallTile: noop,
      createWindowStyled: noop, createDoorStyled: noop, restyleOpening: noop, setCeilingDesign: noop,
      setFloorPattern: (...a: unknown[]) => calls.push(['floor', ...a]),
      ...extra,
    },
  }
}

const FLOOR: RadialState = { surface: 'floor', point: { x: 0.4, y: 0, z: -0.8 } }
const WALL: RadialState = { surface: 'wall', wallId: 'A', point: { x: 0.4, y: 1.2, z: -1.5 } }

const kafelOf = (items: RadialItem[], key: string): RadialItem => {
  const all = items.flatMap((i) => [i, ...(i.children ?? [])])
  return all.find((i) => i.key === key)!
}

describe('the floor «Kafel» ring with shop tiles', () => {
  it('lists the shop tiles after the four stock sizes, each with its photo, size and name', () => {
    const { deps } = harness({ shopFloorTiles: [tile(1)], applyShopFloorTile: () => {} })
    const kafel = kafelOf(buildRadialItems(FLOOR!, deps as never), 'kafel')
    expect(kafel.children!.slice(0, TILE_SIZES.length).map((c) => c.label)).toEqual(TILE_SIZES.map((t) => t.label))
    const shop = kafel.children![TILE_SIZES.length]
    expect(shop.key).toBe('kafel:shop:t1')
    expect(shop.label).toBe('Asl kafel 1')
    expect(shop.tag).toBe('300×300')
    expect(shop.fill).toBeTruthy()
    expect(shop.children).toBeUndefined()
  })

  it('lays the picked tile through the shop pick, not a stock pattern', () => {
    const picked: Material[] = []
    const { deps, calls } = harness({ shopFloorTiles: [tile(1)], applyShopFloorTile: (m: Material) => picked.push(m) })
    const kafel = kafelOf(buildRadialItems(FLOOR!, deps as never), 'kafel')
    kafel.children!.find((c) => c.key === 'kafel:shop:t1')!.onSelect()
    expect(picked.map((m) => m.id)).toEqual(['t1'])
    expect(calls.filter((c) => c[0] === 'floor')).toEqual([])
  })

  it('leaves out a tile with no face to lay: no photo, or no size', () => {
    const { deps } = harness({
      shopFloorTiles: [tile(1, { texture_url: null }), tile(2, { tile_w_mm: null }), tile(3)],
      applyShopFloorTile: () => {},
    })
    const kafel = kafelOf(buildRadialItems(FLOOR!, deps as never), 'kafel')
    expect(kafel.children!.slice(TILE_SIZES.length).map((c) => c.key)).toEqual(['kafel:shop:t3'])
  })

  it('is the four sizes alone while the catalog has not loaded, or has no tiles', () => {
    for (const extra of [{}, { shopFloorTiles: [], applyShopFloorTile: () => {} }, { shopFloorTiles: [tile(1)] }]) {
      const { deps } = harness(extra)
      const kafel = kafelOf(buildRadialItems(FLOOR!, deps as never), 'kafel')
      expect(kafel.children!.map((c) => c.label)).toEqual(TILE_SIZES.map((t) => t.label))
    }
  })

  it('puts the rest behind «Hammasi» once there are more than fit', () => {
    const many = Array.from({ length: SHOP_TILES_INLINE + 3 }, (_, i) => tile(i))
    const picked: string[] = []
    const { deps } = harness({ shopFloorTiles: many, applyShopFloorTile: (m: Material) => picked.push(m.id) })
    const kafel = kafelOf(buildRadialItems(FLOOR!, deps as never), 'kafel')
    const shop = kafel.children!.slice(TILE_SIZES.length)
    expect(shop).toHaveLength(SHOP_TILES_INLINE)
    const all = shop[shop.length - 1]
    expect(all.key).toBe('kafel:shop:all')
    expect(all.label).toBe(i18n.t('studio.radial.dokon_hammasi'))
    expect(all.children!.map((c) => c.key)).toEqual(many.map((m) => `kafel:shop:${m.id}`))
    all.children![many.length - 1].onSelect()
    expect(picked).toEqual([many[many.length - 1].id])
  })

  it('keeps exactly as many as fit inline without «Hammasi»', () => {
    const fit = Array.from({ length: SHOP_TILES_INLINE }, (_, i) => tile(i))
    const { deps } = harness({ shopFloorTiles: fit, applyShopFloorTile: () => {} })
    const kafel = kafelOf(buildRadialItems(FLOOR!, deps as never), 'kafel')
    expect(kafel.children!.slice(TILE_SIZES.length).map((c) => c.key)).toEqual(fit.map((m) => `kafel:shop:${m.id}`))
  })
})

describe('the wall «Kafel» ring with shop tiles', () => {
  it('lists the wall tiles after the sizes; a tap tiles this wall, a second tap every wall', () => {
    const picks: unknown[][] = []
    const { deps } = harness({
      shopWallTiles: [tile(5, { tile_w_mm: 250, tile_h_mm: 400 })],
      applyShopWallTile: (m: Material, all?: boolean) => picks.push([m.id, !!all]),
    })
    const kafel = kafelOf(buildRadialItems(WALL!, deps as never), 'wall-kafel')
    const shop = kafel.children![TILE_SIZES.length]
    expect(shop.key).toBe('wall-kafel:shop:t5')
    expect(shop.tag).toBe('250×400')
    shop.onSelect()
    shop.onSelectAll!()
    expect(picks).toEqual([['t5', false], ['t5', true]])
  })

  it('is the four sizes alone without wall tiles', () => {
    const { deps } = harness()
    const kafel = kafelOf(buildRadialItems(WALL!, deps as never), 'wall-kafel')
    expect(kafel.children!.map((c) => c.label)).toEqual(TILE_SIZES.map((t) => t.label))
  })
})
