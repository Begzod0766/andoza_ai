import { oneWrite } from './keptDraft'
import { useRoomStore } from './roomStore'

/**
 * Empties the room (`reset`: the store's resetRoom, and what is read in its place), but not the shelf: the
 * user's own models are of no one room. These go together: models without their owner are taken for
 * whoever signs in next. And in one write to the device, where an empty shelf would take another tab's along.
 */
export function keepShelf(reset: () => void): void {
  const { userFurniture, emptyMade, emptyVersions, shelfOwner } = useRoomStore.getState()
  oneWrite(() => {
    reset()
    useRoomStore.setState({ userFurniture, emptyMade, emptyVersions, shelfOwner })
  })
}
