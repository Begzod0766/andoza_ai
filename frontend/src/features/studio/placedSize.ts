import { formatDecimal } from '@/lib/utils'
import { measuredFootprints } from './furnitureNudge'

/**
 * A placed piece's size across and deep, metres: the catalogue's (already scaled by the caller) when it has one, else what the
 * 3D view measured off the piece's own model once it loaded (StudioFurniture reports every piece's
 * real extents into `measuredFootprints`, auto-scale, scaleOverride and a cut length included). Null when neither is known yet.
 *
 * A shop piece with no footprint in the catalogue (the chair «10824», 2026-12-13) used to read
 * «0×0 m» in the lists though the 3D view drew it at its model's true size.
 */
export function placedSizeM(itemId: string, w: number, d: number): { w: number; d: number } | null {
  if (w > 0 && d > 0) return { w, d }
  const m = measuredFootprints.get(itemId)
  return m && m.hw > 0 && m.hd > 0 ? { w: m.hw * 2, d: m.hd * 2 } : null
}

/** "0.55×0.55 m", or "—" for a size not known. */
export function sizeLabelM(size: { w: number; d: number } | null): string {
  return size ? `${formatDecimal(size.w, 2)}×${formatDecimal(size.d, 2)} m` : '—'
}
