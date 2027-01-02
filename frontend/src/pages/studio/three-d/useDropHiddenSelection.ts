import { useEffect } from 'react'
import { useRoomStore } from '@/store/roomStore'
import { isHidden } from '@/lib/ownedItems'

/**
 * A selected owned («Sizniki») piece that stops being drawn (a choice from its card, the scan
 * sheet, or a replace) lets go of the selection, so the Delete key never reaches a piece the
 * user cannot see, and a piece set back to «Qoladi» does not come back already selected. So does
 * one made on /mebel that has nothing to show now.
 */
export function useDropHiddenSelection(selectedFurId: string | null, setSelectedFurId: (id: string | null) => void) {
  const hidden = useRoomStore((s) => {
    const f = selectedFurId ? s.furniture.find((x) => x.id === selectedFurId) : undefined
    return f ? isHidden(f) || s.emptyMade.includes(f.furniture_id) : false
  })
  useEffect(() => { if (hidden) setSelectedFurId(null) }, [hidden, setSelectedFurId])
}
