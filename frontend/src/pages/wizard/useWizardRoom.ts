import { useEffect, useRef } from 'react'
import { roomCopyStamp } from '@/lib/roomCopyStamp'
import { useRoomStore } from '@/store/roomStore'
import type { RoomStore } from '@/store/roomStoreTypes'

/**
 * The room the wizard makes, told apart from the one in the store. The answers to the wizard's requests may come after
 * it was left and another room opened, or after "Yangi xona": the id made then is not that room's, and that room's
 * walls are not to be sent as this one's (the recheck of PR #705, studio-705c-2: the new room got the walls and the
 * design of the room opened meanwhile).
 */
function wizardRoom() {
  let last = useRoomStore.getState()
  const stop = useRoomStore.subscribe((s) => { last = s })
  const room = {
    /** The wizard shows it. */
    open: true,
    /** Its draft on the server, until it is made. The store's may be another room's, kept to be offered. */
    draftId: null as string | null,
    /** The type the server has of it. */
    sentType: null as RoomStore['roomType'],
    /** The store holds this room still. */
    get inStore() {
      const s = useRoomStore.getState()
      return s === last || (last.roomId !== null && s.roomId === last.roomId)
    },
    /** This room: as the store has it (edited in the studio since, perhaps), or as the wizard last had it once the
     *  store holds another. */
    get now() { return room.inStore ? useRoomStore.getState() : last },
    /** The server has it as of `at`. */
    made(id: string, name: string, at: string | null) {
      if (room.inStore) {
        // Studio keeps this dirty store on entry. Start its version guard from
        // our CREATE response, then follow our own dimension and layout writes.
        roomCopyStamp(id).current = at
        // The studio opens on this store: its autosave wrote the store's default name over the room's (R2).
        useRoomStore.setState({ roomId: id, name })
      }
      last = { ...room.now, roomId: id, name }
    },
    left() { room.open = false; stop() },
  }
  return room
}
export type WizardRoom = ReturnType<typeof wizardRoom>

/** Call it before the wizard's own effects: they change the store. */
export function useWizardRoom() {
  const ref = useRef<WizardRoom>(null!)
  useEffect(() => {
    ref.current = wizardRoom()
    return () => {
      ref.current.left()
      // The room's starting point: the studio's undo stops at it, as with a room loaded (loadRoom).
      useRoomStore.temporal.getState().clear()
    }
  }, [])
  return {
    /** Taken as a save begins: that save is of this room, whatever is open once it is answered. */
    get current() { return ref.current },
    /** "Yangi xona": another one begins here. */
    startOver() {
      ref.current.left()
      const { resetRoom, userFurniture } = useRoomStore.getState()
      resetRoom()
      useRoomStore.setState({ userFurniture }) // the user's own models are of no one room
      ref.current = wizardRoom()
    },
  }
}
