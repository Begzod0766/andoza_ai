import { getRoom, type Room } from '@/lib/api'
import { ApiError } from '@/lib/api/client'
import { picturesOf, withPictures } from '@/lib/draftPictures'
import type { RoomCopyStamp } from '@/lib/roomCopyStamp'
import type { RoomDraft } from '@/lib/roomDraft'
import { useRoomStore } from '@/store/roomStore'
import type { DesignState } from '@/store/types'

const designOf = (room: unknown) => (room as { state?: { designState?: DesignState } | null } | null)?.state?.designState

/** A draft to restore, with the pictures this device had no room for (lib/draftPictures) from the server's copy. */
export function withServerPictures(d: RoomDraft, copy: Room | null): RoomDraft {
  const design = designOf(d.payload)
  if (!design?.wallCoverings) return d
  const there = designOf(copy)
  return { ...d, payload: { ...d.payload, state: { ...d.payload.state, designState: withPictures(design, picturesOf(d, there), there) } } }
}

/** A draft restored with no connection is in the store without them: before the first save, or they would be gone
 *  from the server too. Throws while the server cannot be read, as the save would. */
export async function bringPictures(roomId: string, stamp: RoomCopyStamp): Promise<void> {
  const left = stamp.missing
  let copy: Room
  try {
    copy = await getRoom(roomId)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return // deleted: the save says so
    throw e
  }
  if (!left || stamp.missing !== left) return // another copy is in the store by now
  stamp.found()
  useRoomStore.setState((s) => ({ designState: withPictures(s.designState, left, designOf(copy)) }))
  // No step back to the room without them.
  useRoomStore.temporal.getState().clear()
}
