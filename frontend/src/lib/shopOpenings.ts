import type { Material } from '@/lib/api/materials'
import type { WallElement } from '@/store/types'

/**
 * A shop's own door or window on an opening («Do'kondan tanlang», seller catalogue step 2,
 * 2026-12-14).
 *
 * A seller uploads a door or a window with its photo, price per piece and size in mm. The
 * opening's sheet lists the approved ones that fit the opening; picking one stores its id (the
 * estimate prices it by the piece, backend smeta._opening_product_lines) and its photo, which the
 * 3D lays on the door leaf or in the window. The built-in styles stay as they are; picking a
 * style clears the shop pick (geometrySlice.updateElement), so the two never mix.
 */

/** How far a product's width or height may be from the opening's and still be offered, mm: one
 *  standard door step (700 → 800). An opening drawn by hand is rarely the exact size. */
export const SHOP_FIT_MM = 100

/** The shop category an opening takes: a door a door; a window or a balcony door (a glazed
 *  unit) a window. */
export function shopOpeningCategory(type: WallElement['type']): 'eshik' | 'deraza' {
  return type === 'eshik' ? 'eshik' : 'deraza'
}

function sizeOf(m: Pick<Material, 'width_mm' | 'height_mm'>): [number, number] | null {
  const w = Number(m.width_mm), h = Number(m.height_mm)
  return m.width_mm != null && m.height_mm != null && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0
    ? [w, h] : null
}

/** How far the product is from the opening's size, mm (both sides added); null with no size. */
function misfit(m: Material, el: Pick<WallElement, 'width' | 'height'>): number | null {
  const size = sizeOf(m)
  return size ? Math.abs(size[0] - el.width) + Math.abs(size[1] - el.height) : null
}

export function fitsOpening(m: Material, el: Pick<WallElement, 'width' | 'height'>): boolean {
  const size = sizeOf(m)
  return size != null && Math.abs(size[0] - el.width) <= SHOP_FIT_MM && Math.abs(size[1] - el.height) <= SHOP_FIT_MM
}

/** The products to offer on this opening: the current pick first (even if the opening has been
 *  resized away from it — it is still what the estimate prices), then those that fit, closest
 *  size first, cheaper first on a tie. Rows with no size (admin and demo rows) are never offered. */
export function shopOpeningChoices(
  products: Material[], el: Pick<WallElement, 'width' | 'height' | 'shopMaterialId'>,
): Material[] {
  const picked = products.filter((m) => m.id === el.shopMaterialId)
  const fitting = products
    .filter((m) => m.id !== el.shopMaterialId && fitsOpening(m, el))
    .sort((a, b) => (misfit(a, el)! - misfit(b, el)!) || a.price_uzs - b.price_uzs)
  return [...picked, ...fitting]
}

/** The photo the 3D draws for a picked door or window: the shop's upload. */
export function shopOpeningPhoto(m: Pick<Material, 'texture_url' | 'image_url'>): string | null {
  return m.texture_url || m.image_url || null
}

export function shopPickPatch(m: Material): Pick<WallElement, 'shopMaterialId' | 'shopPhotoUrl'> {
  return { shopMaterialId: m.id, shopPhotoUrl: shopOpeningPhoto(m) ?? undefined }
}

export function clearShopPick(): Pick<WallElement, 'shopMaterialId' | 'shopPhotoUrl'> {
  return { shopMaterialId: undefined, shopPhotoUrl: undefined }
}

/** Which part of a door photo (u from its left edge, 0…1) a leaf shows on one face. A single
 *  leaf or panel shows all of it; a pair splits it down the middle, the left leaf the left half
 *  as seen from inside (`face` 1, the room side). From outside (`face` −1) the halves swap, so
 *  each viewer sees the photo the right way round across both leaves. */
export function leafPhotoSpan(partKey: string, face: 1 | -1): [number, number] {
  if (partKey !== 'left' && partKey !== 'right') return [0, 1]
  const left = (partKey === 'left') === (face === 1)
  return left ? [0, 0.5] : [0.5, 1]
}
