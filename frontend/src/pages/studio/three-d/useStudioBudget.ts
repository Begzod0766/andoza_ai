import { useEffect, useMemo, useState } from 'react'
import type { Room } from '@/lib/api'
import type { PlacedRoom } from '@/lib/borrowedOpenings'
import { isRoomVisible } from '@/lib/roomFocus'
import { DENSE_TOUCH_LOAD } from '@/lib/studioDisplay'
import { shownFurniture } from '@/lib/shownFurniture'
import { useRoomStore } from '@/store/roomStore'
import { constrainedHardware, siblingLoad, studioBudget, visiblePieces } from './studioQuality'

/** Reuse the visible layout so changing views doesn't run the placement solver twice. */
export function useStudioBudget(
  roomId: string,
  aptRooms: Room[] | undefined,
  siblingsPlaced: readonly PlacedRoom[],
  focusedRoomId: string | null,
  glAttempt: number,
) {
  const [declineCount, setDeclineCount] = useState(0)
  const [touch] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)')?.matches)
  const [lowPower] = useState(() => touch && typeof navigator !== 'undefined' && constrainedHardware(navigator))
  const activePieces = useRoomStore((s) => touch ? visiblePieces(shownFurniture(s)) + s.lights.length : shownFurniture(s).length)
  const emptyMade = useRoomStore((s) => s.emptyMade)
  const neighbours = useMemo(
    () => touch && focusedRoomId !== roomId ? siblingLoad(aptRooms, siblingsPlaced, focusedRoomId, emptyMade) : 0,
    [touch, focusedRoomId, roomId, aptRooms, siblingsPlaced, emptyMade],
  )
  const pieces = neighbours + (touch && !isRoomVisible(focusedRoomId, roomId) ? 0 : activePieces)
  // FocusFade keeps the outgoing meshes mounted for 300 ms. Downshift
  // immediately but wait for them to disappear before rebuilding materials.
  const dense = touch && pieces >= DENSE_TOUCH_LOAD
  const [wasDense, setWasDense] = useState(dense)
  useEffect(() => {
    if (dense === wasDense) return
    if (dense) { setWasDense(true); return; }
    const timer = setTimeout(() => setWasDense(false), 350)
    return () => clearTimeout(timer)
  }, [dense, wasDense])
  const budget = studioBudget(touch, pieces, declineCount, lowPower || wasDense, glAttempt)
  return { ...budget, touch, setDeclineCount }
}
