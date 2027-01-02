import type { PlacedFurniture, UserFurnitureEntry } from '@/store/roomStore'
import type { CatalogFurniture } from '@/lib/api/catalog'
import { isHidden } from '@/lib/ownedItems'
import { isHung, isOnCeiling } from '@/lib/furnitureMount'
import { inferRole } from '@/lib/furnitureRole'
import { isMade } from '@/lib/userShelf'

/** Rugs share the floor with solid furniture in either drag direction. They
 * still have a footprint for walls and other rugs. */
export function furnitureObstacles(
  pieces: readonly PlacedFurniture[], movingId: string,
  catalog: readonly Pick<CatalogFurniture, 'id' | 'name_uz' | 'category'>[],
  /** The user's own models: one made on /mebel is no rug, whatever it is called. */
  own: readonly UserFurnitureEntry[] = [],
): PlacedFurniture[] {
  const moving = pieces.find(f => f.id === movingId)
  if (!moving) return []
  const rug = (f: PlacedFurniture) => {
    if (isMade(own.find(e => e.id === f.furniture_id))) return false
    const row = catalog.find(c => c.id === f.furniture_id)
    return inferRole(row?.category, row?.name_uz || f.name || f.furniture_id) === 'rug'
  }
  const ceiling = isOnCeiling(moving)
  const movingRug = !ceiling && rug(moving)
  return pieces.filter(f => f.id !== movingId && !isHidden(f) && !isHung(f) && !f.tabletop
    && isOnCeiling(f) === ceiling && (ceiling || rug(f) === movingRug))
}
