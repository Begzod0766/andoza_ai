import { useRoomStore } from '@/store/roomStore'
import { visibleStages } from '@/lib/phases'
import { catalogRoomType, effectiveRoomType } from '@/lib/roomType'
import { stageAfterPlacing } from '@/lib/stageView'
import type { FloorPatternId, FloorPatternSettings } from '@/lib/floorGeometry'
import type { Material } from '@/lib/api/materials'
import { applyShopFloorProduct, dropShopFloorFace } from './applyShopFloorProduct'

/**
 * Lays the floor picked off the floor ring, and moves the 3D forward to the Pol stage when it is at an
 * earlier one (phone QA 2026-12-03 K12): at Suvoq the floor is not drawn yet, so the pick changed
 * nothing on screen and only Undo lit up. The same rule a socket placed early follows (stageAfterPlacing).
 */
export function applyFloorPick(floorType: 'parquet' | 'tile', patternId: string, settings: FloorPatternSettings) {
  const s = useRoomStore.getState()
  s.setDesignState({
    floorType,
    floorPattern: { id: patternId as FloorPatternId, settings },
    // The same flag the panel sets: the bare-screed placeholder is only for a floor nobody has chosen yet.
    floorConfigured: true,
  })
  const kind = catalogRoomType(effectiveRoomType(s.roomType, s.name))
  s.setViewStage(stageAfterPlacing('pol', useRoomStore.getState().viewStage, visibleStages(kind).map((st) => st.key)))
}

/**
 * A shop tile picked off the floor ring's «Kafel» (2026-12-17): the floor turns tile (whatever it was),
 * the product is linked for the estimate and its photo laid at its own size (applyShopFloorProduct), and
 * the view moves on to Pol as for any floor pick. A floor type change drops another product's face first,
 * as the panel's type switch does.
 */
export async function pickShopFloorTile(m: Material): Promise<void> {
  const s = useRoomStore.getState()
  if (s.designState.floorType !== 'tile') dropShopFloorFace()
  useRoomStore.getState().setDesignState({ floorType: 'tile', floorConfigured: true })
  const kind = catalogRoomType(effectiveRoomType(s.roomType, s.name))
  s.setViewStage(stageAfterPlacing('pol', useRoomStore.getState().viewStage, visibleStages(kind).map((st) => st.key)))
  await applyShopFloorProduct(m)
}
