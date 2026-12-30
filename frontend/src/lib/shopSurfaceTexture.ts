import type { Material } from '@/lib/api/materials'
import type { WallCovering } from '@/store/types'
import { floorPatternDef, type FloorPatternState, type FloorPatternSettings } from './floorGeometry'
import { TILE_PATTERN_ID } from './tileCatalog'
import { textureFetchUrl } from './sharedWallTexture'

/**
 * A shop's own tile, board and wallpaper, drawn at their real look and size (2026-12-12).
 *
 * A seller uploads a photo of the product's face with its size (tile) or roll width (oboy).
 * Picking the product used to price it and nothing more: the 3D floor kept its generated
 * pattern, a wall tile could not be picked at all, and every paper was laid one metre wide.
 * These turn the row into what the 3D draws. A row with no photo, or a tile with no size,
 * gives `null` and the caller leaves the surface exactly as it was.
 */

/** Plank pattern a board photo is laid in when the floor has none of its own yet. */
const BOARD_PATTERN_ID = 'wood_strip'

/** The photo the 3D may lay as this product's face (backend Material.texture_url): a shop's
 *  upload, or a face cut from a catalogue row's picture. A row whose image is only a picture
 *  of the product (a box, a room) gives none. */
export function shopTextureUrl(m: Pick<Material, 'texture_url'>): string | null {
  return m.texture_url || null
}

/** The tile's size in mm, short side first; null when the row gives none or a nonsense one. */
export function shopTileSizeMm(m: Pick<Material, 'tile_w_mm' | 'tile_h_mm'>): [number, number] | null {
  const a = Number(m.tile_w_mm), b = Number(m.tile_h_mm)
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 20 || b < 20 || a > 4000 || b > 4000) return null
  return [Math.min(a, b), Math.max(a, b)]
}

/** The floor area a board's face photo shows, mm [across the image, down it]; null when the
 *  row gives none or a nonsense one. Each slab of the floor is then that patch of planks. */
export function shopFaceSizeMm(m: Pick<Material, 'face_w_mm' | 'face_h_mm'>): [number, number] | null {
  const w = Number(m.face_w_mm), h = Number(m.face_h_mm)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 50 || h < 50 || w > 5000 || h > 5000) return null
  return [w, h]
}

function roughnessOf(m: Pick<Material, 'pbr_roughness'>): number | undefined {
  const r = Number(m.pbr_roughness)
  return Number.isFinite(r) && r >= 0 && r <= 1 ? r : undefined
}

/**
 * The floor pattern for a picked shop floor product, or null when it brings no face to draw
 * (no photo; a tile with no size).
 *
 * A tile keeps the chosen bond and angle (default stack bond), each slab the product's own
 * size with its photo on it. A board whose photo is a patch of several planks with its real
 * size (`face_w_mm`/`face_h_mm`, a catalogue face) is laid as that patch, edge to edge with no
 * joint of its own, so the planks in the photo are the planks on the floor at their true width.
 * Any other board keeps the floor's plank pattern when it has one, else a plain strip, with the
 * photo on every plank: such a row carries no plank size.
 *
 * Each piece maps the image's width down its long side (floorGeometry localUvFrame), so a
 * portrait photo (`aspect` = width / height below 1) is turned a quarter to run the same way.
 */
export function shopFloorPattern(
  m: Material,
  floorType: string,
  current: FloorPatternState | null | undefined,
  aspect: number | null = null,
): FloorPatternState | null {
  const url = shopTextureUrl(m)
  if (!url) return null
  const roughness = roughnessOf(m)
  const textureRotation: 0 | 90 = aspect != null && aspect > 0 && aspect < 0.95 ? 90 : 0
  if (floorType === 'tile') {
    const size = shopTileSizeMm(m)
    if (!size) return null
    const [short, long] = size
    const layout = current?.id === 'brick_bond' || current?.id === TILE_PATTERN_ID ? current : null
    return {
      id: layout?.id ?? TILE_PATTERN_ID,
      settings: {
        rotationDeg: layout?.settings?.rotationDeg,
        plankLengthCm: long / 10,
        plankWidthCm: short / 10,
        textureUrl: url,
        textureRotation,
        baseColor: '#ffffff',
        gapMm: layout?.settings?.gapMm ?? 0.5,
        bevelMm: layout?.settings?.bevelMm ?? 1.5,
        colorVariation: 0.12,
        roughness,
        shopMaterialId: m.id,
      },
    }
  }
  // Parket / laminat.
  const face = shopFaceSizeMm(m)
  if (face) {
    const [w, h] = face
    return {
      id: TILE_PATTERN_ID,
      settings: {
        plankLengthCm: Math.max(w, h) / 10,
        plankWidthCm: Math.min(w, h) / 10,
        textureUrl: url,
        // The patch's long side is its width unless it is taller than wide.
        textureRotation: w < h ? 90 : 0,
        baseColor: '#ffffff',
        gapMm: 0,
        bevelMm: 0,
        colorVariation: 0,
        rotationDeg: current?.settings?.rotationDeg,
        roughness,
        shopMaterialId: m.id,
      },
    }
  }
  // The tile's stack bond is no board pattern.
  const keep = current && current.id !== TILE_PATTERN_ID ? current : null
  const id = keep?.id ?? BOARD_PATTERN_ID
  const def = floorPatternDef(id)
  return {
    id,
    settings: {
      ...(keep?.settings ?? {}),
      plankLengthCm: keep?.settings?.plankLengthCm ?? def?.defaultLengthCm,
      plankWidthCm: keep?.settings?.plankWidthCm ?? def?.defaultWidthCm,
      textureUrl: url,
      textureRotation,
      baseColor: '#ffffff',
      roughness,
      shopMaterialId: m.id,
    },
  }
}

/**
 * The floor pattern once a product with no face of its own is picked: a face an earlier shop
 * product put there comes off (it is not this product), anything the user laid stays.
 */
export function withoutShopFloorFace(current: FloorPatternState | null | undefined): FloorPatternState | null | undefined {
  if (!current?.settings?.shopMaterialId) return current
  const settings: FloorPatternSettings = { ...current.settings }
  delete settings.shopMaterialId
  delete settings.roughness
  delete settings.baseColor
  settings.textureUrl = null
  return { ...current, settings }
}

/**
 * A wall covering of a shop wall tile, or null when it brings no face (no photo, no size).
 *
 * The photo is one tile, laid the way it was shot: a landscape photo puts the tile's long side
 * across the wall. `repeatX` is tiles per metre across; `repeatY` stretches the image's own
 * aspect to the tile's (see WallComponents), so `aspect` is the photo's width / height.
 * A wall already tiled to a height keeps that height and the paint above it (wallTileCovering).
 */
export function shopWallTileCovering(
  m: Material,
  aspect: number | null,
  previous?: WallCovering,
): Extract<WallCovering, { kind: 'texture' }> | null {
  const url = shopTextureUrl(m)
  const size = shopTileSizeMm(m)
  if (!url || !size) return null
  const a = aspect && Number.isFinite(aspect) && aspect > 0 ? aspect : 1
  const [short, long] = size
  const across = a >= 1 ? long : short
  const up = a >= 1 ? short : long
  const kept = previous && previous.kind === 'texture' && previous.finish === 'tile' && previous.tileHeightMm
    ? { tileHeightMm: previous.tileHeightMm, ...(previous.aboveColor && { aboveColor: previous.aboveColor }) }
    : {}
  return {
    ...kept,
    kind: 'texture',
    url,
    color: '#ffffff',
    repeatX: 1000 / across,
    repeatY: across / (up * a),
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    finish: 'tile',
    // Which product this is, so the estimate prices it (smeta.py _wall_tile_lines).
    shopMaterialId: m.id,
  }
}

/**
 * Images per metre across the wall for a paper: one roll width per image when the roll's
 * width is known, else the panel's old 1 m default. The photo is the pattern across one roll
 * (as the seller form asks), and `repeatY` 1 keeps its aspect, so its height follows.
 */
export function wallpaperRepeatX(widthCm: number | null | undefined): number {
  const w = Number(widthCm)
  return Number.isFinite(w) && w >= 20 && w <= 400 ? 100 / w : 1
}

/**
 * `repeatY` for a paper whose pattern repeats every `rapportCm` down the wall (the seller's
 * rapport, 2026-12-13): one image is one roll width across and one rapport tall. The 3D draws
 * `repeatX * aspect * repeatY` images per metre up (WallComponents), so that is 100 / rapport.
 * 1 (the photo's own aspect, as before) with no rapport, no roll width or no photo shape.
 */
export function wallpaperRepeatY(widthCm: number | null | undefined, rapportCm: number | null | undefined, aspect: number | null): number {
  const r = Number(rapportCm)
  if (!Number.isFinite(r) || r < 1 || r > 200 || !aspect || !Number.isFinite(aspect) || aspect <= 0) return 1
  return 100 / r / (wallpaperRepeatX(widthCm) * aspect)
}

/** A photo's width / height, or null if it will not load. */
export function loadImageAspect(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : null)
    img.onerror = () => resolve(null)
    // The texture loader's own URL, so the bytes come from the same cache entry.
    img.src = textureFetchUrl(url)
  })
}
