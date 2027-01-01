import { useRoomStore } from './roomStore'

/**
 * Empties the room (`reset` is the store's resetRoom), but not the shelf: the user's own models are of no
 * one room. The three go together: models without their owner are taken for whoever signs in next.
 */
export function keepShelf(reset: () => void): void {
  const { userFurniture, emptyMade, shelfOwner } = useRoomStore.getState()
  reset()
  useRoomStore.setState({ userFurniture, emptyMade, shelfOwner })
}
