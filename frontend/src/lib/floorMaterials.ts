import type { MaterialParams } from '@/lib/api/materials'

/** The shop floor products listed for a floor of *category* (parket | laminat | plitka).
 *  A tile list asks for floor tiles only: shops mark a tile for the floor, the wall or both
 *  (2026-12-12), and a wall-only tile must not be laid on a floor. Shared by the floor
 *  panel and the add sheet, so both list the same products. */
export function floorMaterialParams(category: string, q: string): MaterialParams {
  return {
    category,
    ...(category === 'plitka' ? { surface: 'pol' as const } : {}),
    q: q || undefined,
    per_page: 20,
  }
}
