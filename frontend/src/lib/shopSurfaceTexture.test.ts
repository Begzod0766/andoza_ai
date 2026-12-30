import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { Material } from '@/lib/api/materials'
import {
  shopFaceSizeMm, shopFloorPattern, shopTileSizeMm, shopWallTileCovering, wallpaperRepeatX, wallpaperRepeatY, withoutShopFloorFace,
} from './shopSurfaceTexture'

function mat(over: Partial<Material>): Material {
  return {
    id: 'm1', store_id: 's1', category: 'plitka', name_uz: 'Kafel', unit: 'm2', price_uzs: 120000,
    color_hex: null, texture_key: 'materials/a.jpg', pbr_roughness: 0.15,
    texture_url: '/media/materials/a.jpg', tile_w_mm: 300, tile_h_mm: 600, ...over,
  }
}

describe('shopFloorPattern', () => {
  it('lays a tile at its own size, with its photo and roughness', () => {
    const p = shopFloorPattern(mat({}), 'tile', null)!
    expect(p.id).toBe('stake_bond')
    expect(p.settings).toMatchObject({
      plankLengthCm: 60, plankWidthCm: 30, textureUrl: '/media/materials/a.jpg',
      textureRotation: 0, roughness: 0.15, shopMaterialId: 'm1',
    })
  })

  it('changes the tile product without losing the selected bond, rotation or joints', () => {
    const before = { id: 'brick_bond' as const, settings: { rotationDeg: 45 as const, gapMm: 2, plankWidthCm: 75 } }
    const p = shopFloorPattern(mat({}), 'tile', before)!
    expect(p.id).toBe('brick_bond')
    expect(p.settings).toMatchObject({ rotationDeg: 45, gapMm: 2, plankWidthCm: 30, plankLengthCm: 60, shopMaterialId: 'm1' })
    expect(shopFloorPattern(mat({}), 'tile', { id: 'herringbone' })!.id).toBe('stake_bond')
  })

  it('turns a portrait photo to run down the tile', () => {
    expect(shopFloorPattern(mat({}), 'tile', null, 0.5)!.settings!.textureRotation).toBe(90)
    expect(shopFloorPattern(mat({}), 'tile', null, 1.6)!.settings!.textureRotation).toBe(0)
  })

  it('gives nothing for a row with no photo (admin/seed) or a tile with no size', () => {
    expect(shopFloorPattern(mat({ texture_url: null }), 'tile', null)).toBeNull()
    expect(shopFloorPattern(mat({ tile_w_mm: null, tile_h_mm: null }), 'tile', null)).toBeNull()
  })

  it('keeps the floor plank pattern for a board, with the photo on each plank', () => {
    const current = { id: 'herringbone' as const, settings: { plankLengthCm: 50, plankWidthCm: 8, gapMm: 1 } }
    const p = shopFloorPattern(mat({ category: 'parket', tile_w_mm: null, tile_h_mm: null, pbr_roughness: 0.5 }), 'parquet', current)!
    expect(p.id).toBe('herringbone')
    expect(p.settings).toMatchObject({ plankLengthCm: 50, plankWidthCm: 8, gapMm: 1, textureUrl: '/media/materials/a.jpg', roughness: 0.5 })
  })

  it('lays a board as a strip when the floor has no pattern or a tile one', () => {
    const board = mat({ category: 'laminat', tile_w_mm: null, tile_h_mm: null })
    expect(shopFloorPattern(board, 'laminate', null)!.id).toBe('wood_strip')
    expect(shopFloorPattern(board, 'laminate', { id: 'stake_bond', settings: {} })!.id).toBe('wood_strip')
  })
})

describe('a catalogue board face (a patch of planks with its real size)', () => {
  const board = mat({
    category: 'laminat', tile_w_mm: null, tile_h_mm: null, pbr_roughness: 0.5,
    texture_key: 'materials/faces/m1.webp', texture_url: '/media/materials/faces/m1.webp',
    face_w_mm: 554, face_h_mm: 429,
  })

  it('lays the patch edge to edge at its real size, whatever pattern the floor had', () => {
    const current = { id: 'herringbone' as const, settings: { plankLengthCm: 50, plankWidthCm: 8, gapMm: 1, rotationDeg: 90 as const } }
    const p = shopFloorPattern(board, 'laminate', current)!
    expect(p.id).toBe('stake_bond')
    expect(p.settings).toMatchObject({
      plankLengthCm: 55.4, plankWidthCm: 42.9, gapMm: 0, bevelMm: 0, colorVariation: 0,
      textureUrl: '/media/materials/faces/m1.webp', textureRotation: 0, rotationDeg: 90, shopMaterialId: 'm1',
    })
  })

  it('turns a patch taller than wide, from its size not the photo', () => {
    const p = shopFloorPattern({ ...board, face_w_mm: 300, face_h_mm: 600 }, 'parquet', null, 1.5)!
    expect(p.settings).toMatchObject({ plankLengthCm: 60, plankWidthCm: 30, textureRotation: 90 })
  })

  it('a nonsense size falls back to the photo on every plank', () => {
    const p = shopFloorPattern({ ...board, face_w_mm: 5, face_h_mm: 429 }, 'laminate', null)!
    expect(p.id).toBe('wood_strip')
  })

  it('shopFaceSizeMm reads the pair and refuses nonsense', () => {
    expect(shopFaceSizeMm({ face_w_mm: 554, face_h_mm: 429 })).toEqual([554, 429])
    expect(shopFaceSizeMm({ face_w_mm: null, face_h_mm: 429 })).toBeNull()
    expect(shopFaceSizeMm({ face_w_mm: 9000, face_h_mm: 429 })).toBeNull()
  })
})

describe('withoutShopFloorFace', () => {
  it("takes a shop product's face off and leaves the rest", () => {
    const p = shopFloorPattern(mat({}), 'tile', null)!
    const out = withoutShopFloorFace(p)!
    expect(out.id).toBe('stake_bond')
    expect(out.settings).toMatchObject({ plankLengthCm: 60, plankWidthCm: 30, textureUrl: null })
    expect(out.settings!.shopMaterialId).toBeUndefined()
    expect(out.settings!.roughness).toBeUndefined()
  })

  it('leaves a floor the user laid alone', () => {
    const own = { id: 'chevron' as const, settings: { textureUrl: '/mine.jpg' } }
    expect(withoutShopFloorFace(own)).toBe(own)
    expect(withoutShopFloorFace(null)).toBeNull()
  })
})

describe('shopWallTileCovering', () => {
  it('sizes a landscape photo so one image is one tile, long side across', () => {
    const c = shopWallTileCovering(mat({}), 2, undefined)!
    expect(c).toMatchObject({ kind: 'texture', finish: 'tile', url: '/media/materials/a.jpg' })
    // 600 mm across => 1/0.6 per metre; 300 mm up: images per metre up = repeatX * aspect * repeatY.
    expect(c.repeatX).toBeCloseTo(1 / 0.6)
    expect(c.repeatX * 2 * c.repeatY).toBeCloseTo(1 / 0.3)
  })

  it('stands a portrait photo up, and corrects a photo not cut to the tile', () => {
    const c = shopWallTileCovering(mat({}), 0.8, undefined)!
    expect(c.repeatX).toBeCloseTo(1 / 0.3)
    expect(c.repeatX * 0.8 * c.repeatY).toBeCloseTo(1 / 0.6)
  })

  it('keeps the height of a wall already tiled to one', () => {
    const prev = {
      kind: 'texture' as const, url: '/wall/tile/plain-600x600.jpg', color: '#fff', repeatX: 1, repeatY: 1,
      offsetX: 0, offsetY: 0, rotation: 0, finish: 'tile' as const, tileHeightMm: 1500, aboveColor: '#eee',
    }
    expect(shopWallTileCovering(mat({}), 1, prev)).toMatchObject({ tileHeightMm: 1500, aboveColor: '#eee' })
  })

  it('names the product, so the estimate prices it', () => {
    expect(shopWallTileCovering(mat({ id: 'tile-42' }), 1)?.shopMaterialId).toBe('tile-42')
  })

  it('gives nothing without a photo or a size', () => {
    expect(shopWallTileCovering(mat({ texture_url: null }), 1)).toBeNull()
    expect(shopWallTileCovering(mat({ tile_w_mm: null, tile_h_mm: null }), 1)).toBeNull()
  })
})

describe('shopTileSizeMm', () => {
  it('orders the sides and refuses nonsense', () => {
    expect(shopTileSizeMm({ tile_w_mm: 600, tile_h_mm: 300 })).toEqual([300, 600])
    expect(shopTileSizeMm({ tile_w_mm: 0, tile_h_mm: 300 })).toBeNull()
  })
})

describe('wallpaperRepeatX', () => {
  it('lays one image per roll width when known, else the old 1 m', () => {
    expect(wallpaperRepeatX(106)).toBeCloseTo(1 / 1.06)
    expect(wallpaperRepeatX(53)).toBeCloseTo(1 / 0.53)
    expect(wallpaperRepeatX(null)).toBe(1)
    expect(wallpaperRepeatX(undefined)).toBe(1)
    expect(wallpaperRepeatX(5)).toBe(1)
  })
})

describe('wallpaperRepeatY', () => {
  it('repeats the pattern down the wall at the rapport', () => {
    // 53 cm roll, 64 cm rapport, a square photo: images per metre up = repeatX * aspect * repeatY.
    const y = wallpaperRepeatY(53, 64, 1)
    expect(wallpaperRepeatX(53) * 1 * y).toBeCloseTo(100 / 64)
    const tall = wallpaperRepeatY(106, 53, 0.5)
    expect(wallpaperRepeatX(106) * 0.5 * tall).toBeCloseTo(100 / 53)
  })

  it('keeps the photo\'s own aspect without a rapport or a shape', () => {
    expect(wallpaperRepeatY(53, null, 1)).toBe(1)
    expect(wallpaperRepeatY(53, undefined, 1)).toBe(1)
    expect(wallpaperRepeatY(53, 0, 1)).toBe(1)
    expect(wallpaperRepeatY(53, 64, null)).toBe(1)
    expect(wallpaperRepeatY(53, 900, 1)).toBe(1)
  })
})

// Review 2026-12-21, 07: one image is one roll width, so a wall takes (its length / the roll's width)
// images across. WallComponents builds the wall's UV with setUvTransform(…, wallLengthM * repeatX, …):
// the same transform here, read back as the number of repeats across the wall.
describe('repeats across a wall (WallComponents planar UV)', () => {
  const across = (wallM: number, widthCm: number) =>
    new THREE.Matrix3().setUvTransform(0, 0, wallM * wallpaperRepeatX(widthCm), 2.7, 0, 0.5, 0.5).elements[0]

  it('a 3.18 m wall takes 6 repeats of a 53 cm roll and 3 of a 106 cm roll', () => {
    expect(across(3.18, 53)).toBeCloseTo(6, 9)
    expect(across(3.18, 106)).toBeCloseTo(3, 9)
  })

  it('a roll width the seller did not give falls back to one image per metre', () => {
    expect(across(3.18, Number.NaN)).toBeCloseTo(3.18, 9)
  })
})
