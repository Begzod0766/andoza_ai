import { useMemo } from 'react'
import { namedPieces } from '@/lib/madePiece'
import { useRoomStore, type PlacedFurniture } from '@/store/roomStore'

/** The open room's pieces whose name says what they are (lib/madePiece namedPieces): for what reads a sink, a
 *  bath or a shower off the name. */
export function useNamedFurniture(): PlacedFurniture[] {
  const furniture = useRoomStore((s) => s.furniture)
  const userFurniture = useRoomStore((s) => s.userFurniture)
  const emptyMade = useRoomStore((s) => s.emptyMade)
  return useMemo(() => namedPieces({ userFurniture, emptyMade }, furniture), [furniture, userFurniture, emptyMade])
}
