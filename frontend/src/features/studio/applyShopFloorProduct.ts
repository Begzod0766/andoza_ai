import { useRoomStore } from '@/store/roomStore'
import type { Material } from '@/lib/api/materials'
import { loadImageAspect, shopFloorPattern, shopTextureUrl, withoutShopFloorFace } from '@/lib/shopSurfaceTexture'

/**
 * Picks a shop floor product: links it for the estimate (`surfaces.floor`, as before) and, when
 * the shop gave its face (a photo, and a tile's size), lays that face on the 3D floor at its real
 * size and roughness (lib/shopSurfaceTexture). A product with no face leaves the floor as drawn,
 * except a face an earlier product put there, which is not this one's and comes off.
 *
 * The photo's shape is read first (one small fetch the swatch has usually made already) so a
 * portrait shot runs down the plank; a pick made meanwhile wins.
 */
export async function applyShopFloorProduct(m: Material): Promise<void> {
  useRoomStore.getState().applySurface('floor', m.id)
  const url = shopTextureUrl(m)
  const aspect = url ? await loadImageAspect(url) : null
  const s = useRoomStore.getState()
  if (s.surfaces.floor !== m.id) return
  const ds = s.designState
  const next = shopFloorPattern(m, ds.floorType, ds.floorPattern, aspect)
  if (next) {
    s.setDesignState({ floorPattern: next, floorConfigured: true })
    return
  }
  const cleared = withoutShopFloorFace(ds.floorPattern)
  if (cleared !== ds.floorPattern) s.setDesignState({ floorPattern: cleared })
}

/** A floor type change unlinks the product (callers clear `surfaces.floor`); its face goes too. */
export function dropShopFloorFace(): void {
  const s = useRoomStore.getState()
  const cleared = withoutShopFloorFace(s.designState.floorPattern)
  if (cleared !== s.designState.floorPattern) s.setDesignState({ floorPattern: cleared })
}
