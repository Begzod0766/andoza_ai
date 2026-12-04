import { useRoomStore } from '@/store/roomStore'
import { visibleStages } from '@/lib/phases'
import { catalogRoomType, effectiveRoomType } from '@/lib/roomType'
import { stageAfterPlacing } from '@/lib/stageView'
import type { FloorPatternId, FloorPatternSettings } from '@/lib/floorGeometry'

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
