import { useMemo } from 'react'
import { namedPieces } from '@/lib/madePiece'
import { shownFurniture } from '@/lib/shownFurniture'
import { useRoomStore, type PlacedFurniture } from '@/store/roomStore'

/** The open room's pieces that have something to show (lib/shownFurniture): what a component draws, lists or measures. */
export const useShownFurniture = (): PlacedFurniture[] => useRoomStore(shownFurniture)

/** Of those, the ones whose name says what they are (lib/madePiece namedPieces): for what reads a sink, a bath
 *  or a shower off the name. */
export function useNamedFurniture(): PlacedFurniture[] {
  const furniture = useShownFurniture()
  const userFurniture = useRoomStore((s) => s.userFurniture)
  const emptyMade = useRoomStore((s) => s.emptyMade)
  return useMemo(() => namedPieces({ userFurniture, emptyMade }, furniture), [furniture, userFurniture, emptyMade])
}
