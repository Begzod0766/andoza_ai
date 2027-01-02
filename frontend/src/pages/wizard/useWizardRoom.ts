import { useContext, useEffect, useRef } from 'react'
import { QueryClientContext, type QueryClient } from '@tanstack/react-query'
import { deleteDraftRoom, getRoom, RoomChangedError, updateRoom, type Room, type UpdateRoomData } from '@/lib/api'
import { roomContentChanged } from '@/lib/autosave'
import { saveBegan, saveSettled } from '@/features/mebel/savesUnderWay'
import { roomCopy, roomCopyStamp } from '@/lib/roomCopyStamp'
import { clearRoomDraft, lastRoomEditAt, readRoomDraft, sentOf, writeRoomDraft, type Sent } from '@/lib/roomDraft'
import { measures, sameMeasures, type Measures } from '@/lib/roomMeasures'
import { newerRoom } from '@/pages/studio/saveRoomDesign'
import { useAuthStore } from '@/store/authStore'
import { useRoomStore } from '@/store/roomStore'
import { keepShelf } from '@/store/keepShelf'
import type { RoomStore } from '@/store/roomStoreTypes'

type Dimensions = Pick<UpdateRoomData, 'ceiling_h' | 'geometry'>
/** What the wizard sends: with its type, and the name after it, when another one was picked since the last time. */
type Entered = Dimensions & Pick<UpdateRoomData, 'room_type' | 'name'>
const wallsOf = (s: RoomStore) => JSON.stringify([s.ceilingHeight, s.geometry])

const signedInAs = () => useAuthStore.getState().user?.id ?? null

/**
 * The room the wizard makes, told apart from the one in the store. The answers to the wizard's requests may come after
 * it was left and another room opened, or after "Yangi xona": the id made then is not that room's, and that room's
 * walls are not to be sent as this one's (the recheck of PR #705, studio-705c-2: the new room got the walls and the
 * design of the room opened meanwhile). Nor are the walls entered here to go over those its own studio has saved since
 * (the check of PR #709, wizard-709-2).
 */
function wizardRoom(queryClient: QueryClient | undefined) {
  const user = signedInAs()
  /** Edited or saved in its studio since the wizard was left: what it has now is the studio's to save. */
  let studios = false
  /** Its walls were changed in its studio, opened again on the server's copy: these do not go over them. */
  let rebuilt = false
  /** Another device changed the rest of it, and the store does not have that: its studio is to ask, not to save over it. */
  let apart = false
  /** Its latest copy, as the server had it. */
  let seen: Room | null = null
  /** Which walls are to be sent: later ones take the place of those before. */
  let turn = 0
  /** The walls in the store as its last save began. */
  let entered = ''
  /** Edits of its studio kept on the device: not saved yet, or not offered yet. */
  const kept = () => !!user && ![undefined, room.offered].includes(readRoomDraft(user, room.now.roomId)?.editedAt)
  /** What the wizard sent, and what the server made of it: these walls are its own to go over. */
  const ours: Measures[] = []
  /** What was sent with no answer since the last one: the server may have any of it. Its studio is to know it too. */
  let unanswered: Sent[] = []
  const patch = async (id: string, dims: Entered, over?: string | null, copy: ReturnType<typeof roomCopy> | false = roomCopy()) => {
    ours.push(measures(dims))
    const sent = sentOf({ ...seen, ...dims })
    const saved = (seen = room.known = await updateRoom(id, { ...dims, expected_updated_at: over ?? undefined }, { copy }).catch((e) => {
      roomCopyStamp(id).sent = unanswered = [...unanswered, sent]
      throw e
    }))
    roomCopyStamp(id).sent = unanswered = []
    ours.push(measures(saved))
    // Nothing of it is left to offer.
    const draft = room.offered && user ? readRoomDraft(user, id) : null
    if (draft && draft.editedAt === room.offered) {
      clearRoomDraft(user, id, room.offered)
    }
    return saved
  }
  const room = {
    /** The wizard shows it. */
    open: true,
    /** It was made by the wizard before, and may have been finished and changed since. What the wizard shows is its old
     *  draft: that does not go over other walls (709-1: it did, and the door put in meanwhile was gone). */
    resumed: false,
    waitingForCreate: false,
    /** Its draft on the server, until it is made. The store's may be another room's, kept to be offered. */
    draftId: null as string | null,
    /** The type the server has of it. */
    sentType: null as RoomStore['roomType'],
    ours,
    /** When its walls were last kept on the device to be offered. */
    offered: 0,
    sentPosition: null as { x: number; z: number } | null,
    /** The store holds it still, as the wizard left it or as its studio went on from there. Opened again after another
     *  room, it is the server's copy, without what the wizard has not sent. */
    inStore: true,
    /** This room as the store has it, or as it last had it. */
    now: useRoomStore.getState(),
    /** Its saves, up to the last one asked for. */
    saves: Promise.resolve() as Promise<unknown>,
    /** The server's answer to the last save of it. */
    known: null as Room | null,
    /** The server has it. */
    made(known: Room, name: string) {
      seen = room.known = known
      ours.push(measures(known))
      room.now = { ...room.now, roomId: known.id, name }
      if (!room.inStore) return
      // Studio keeps this dirty store on entry. Start its version guard from
      // our CREATE response, then follow our own dimension and layout writes.
      roomCopyStamp(known.id).current = known.updated_at ?? null
      // The studio opens on this store: its autosave wrote the store's default name over the room's (R2).
      useRoomStore.setState({ roomId: known.id, name })
    },
    /** Saves its walls, over any version while the wizard shows them, unless it was resumed. What does not reach the
     *  server before it is left goes only over walls of its own, and not at all once its studio has edited or saved what
     *  it left. */
    async save(id: string, dims: Entered) {
      turn++
      entered = wallsOf(room.now)
      try {
        if (!room.open) return await saveLate(id, dims)
        // Over the version known first: on its way for long, it may come after a save of the studio.
        await patch(id, dims, roomCopyStamp(id).current).catch(async (e) => {
          if (!(e instanceof RoomChangedError)) throw e
          await (room.open && !room.resumed ? saveOver(id, dims) : saveLate(id, dims))
        })
      } catch (e) {
        if (!room.open && !studios && seen) offerLater(id, dims, seen)
        throw e
      }
    },
    left() { room.open = false },
  }
  /** Notes another device's design in the copy read: the store does not have it. */
  const compare = (there: Room) => { apart ||= !!room.known && designOf(room.known, room.sentPosition) !== designOf(there, room.sentPosition) }
  /** The walls on the screen go over whatever was saved meanwhile. With another device's design in that, the store's
   *  stamp stays behind, and its studio asks: it wrote over that design without a word (finding 710-3). */
  async function saveOver(id: string, dims: Entered): Promise<void> {
    const there = (seen = await getRoom(id))
    if (!room.open) return saveLate(id, dims)
    compare(there)
    try {
      await patch(id, dims, there.updated_at, apart ? false : roomCopy())
    } catch (e) {
      if (!(e instanceof RoomChangedError)) throw e
      return saveOver(id, dims)
    }
  }
  async function saveLate(id: string, dims: Entered): Promise<void> {
    // Opened again from the server's copy, and edited: that goes first, or the studio would ask about it, and not offer
    // what it could not save.
    if (!room.inStore) await unedited(id, kept)
    if (studios) return
    const there = (seen = await getRoom(id))
    if (!room.inStore && edited(id, kept)) return saveLate(id, dims) // since it was asked for
    const { known } = room
    // Named elsewhere since, or its type picked there: that stays, and only the walls are sent.
    if (known && (there.name !== known.name || there.room_type !== known.room_type)) dims = { ceiling_h: dims.ceiling_h, geometry: dims.geometry }
    if (!room.inStore && !('room_type' in dims) && sameMeasures(measures(there), measures(dims))) return // put back from what was offered
    if (rebuilt || !ours.some((walls) => sameMeasures(walls, measures(there)))) {
      if (studios) return
      // Nothing was entered here since its last save: there is nothing to offer, and its studio opens on theirs.
      if (!known || !sameMeasures(measures(known), measures(dims))) offerLater(id, dims, there)
      // Of a wizard left too, while the store holds it. With a wall typed since, that is an unsaved edit, and stays one.
      else if (room.inStore && wallsOf(room.now) === entered) useRoomStore.setState({ isDirty: false })
      return
    }
    compare(there)
    try {
      const saved = await patch(id, dims, there.updated_at, room.inStore && !apart ? roomCopy() : false)
      // Its studio may be open on the copy read before: it shows this one then.
      if (!room.inStore) queryClient?.setQueryData<Room>(['room', id], (kept) => kept && newerRoom(kept, saved))
    } catch (e) {
      if (!(e instanceof RoomChangedError)) throw e
      return saveLate(id, dims) // changed since it was read
    }
  }
  /** Other walls were saved there meanwhile, or these could not be. They are offered when the room is opened, with the
   *  rest as it is. With the store still holding them they are its unsaved edit, which its studio saves. Only other
   *  walls there are another's to go over: those entered here were made on the copy before them. */
  function offerLater(id: string, dims: Entered, there: Room) {
    // Opened again, its studio asks about them as it opens only, and writes over them with its next edit.
    if (!room.inStore && (useRoomStore.getState().roomId === id || kept())) room.saves = Promise.allSettled([room.saves, afterEdit(id, dims)])
    if (!user || signedInAs() !== user || kept()) return
    const saved = queryClient?.getQueryData<Room>(['room', id]) // by its studio, perhaps, and not read here since
    if (saved) there = newerRoom(there, saved)
    const { geometry, ceilingHeight } = room.now
    const theirs = rebuilt || !ours.some((walls) => sameMeasures(walls, measures(there)))
    const base = (theirs ? room.known?.updated_at : there.updated_at) ?? null
    const offered = (room.offered = Date.now())
    if (room.inStore) lastRoomEditAt.current = offered
    writeRoomDraft(user, id, base, {
      ceiling_h: dims.ceiling_h, geometry: dims.geometry, name: there.name, state: { ...there.state, geometry, ceilingHeight }, surfaces: there.surfaces ?? {},
    }, { editedAt: offered, conflict: base !== (there.updated_at ?? null), sent: unanswered, apartmentId: there.apartment_id, roomType: there.room_type })
  }
  /** Tries again once the next edit made in its studio is saved, unless they were asked about before that. */
  async function afterEdit(id: string, dims: Entered) {
    const now = turn
    const next = edited(id, kept) || await new Promise<boolean>((done) => {
      const unwatch = useRoomStore.subscribe((s) => {
        if (s.roomId === id && !s.isDirty) return
        unwatch()
        done(s.roomId === id && !!user && readRoomDraft(user, id)?.editedAt === room.offered)
      })
    })
    if (next) await unedited(id, kept)
    if (next && now === turn) await room.save(id, dims) // no later ones were asked for meanwhile
  }
  const stop = useRoomStore.subscribe((s, prev) => {
    if (!room.open) {
      const its = s.roomId !== null && s.roomId === room.now.roomId
      if (room.inStore && !its) { room.inStore = false; void settled().then(stop) }
      if (!room.inStore) {
        if (its && prev.roomId === s.roomId && s.isDirty && wallsOf(s) !== wallsOf(prev)) rebuilt = true
        return
      }
      // As the studio tells an edit (its autosave), and a save of everything in the store.
      if (s.roomId === prev.roomId && (s.isDirty ? roomContentChanged(prev, s) : prev.isDirty)) studios = true
    }
    room.now = s
  })
  /** Resolves once none of its saves is left, those tried again too. */
  async function settled() {
    for (let saves; saves !== room.saves;) { saves = room.saves; await saves.catch(() => {}) }
  }
  return room
}
export type WizardRoom = ReturnType<typeof wizardRoom>

/** Ignore only this wizard's own layout write, including when its reply was lost. */
const designOf = (r: Room, sent: WizardRoom['sentPosition']) => {
  const pos = r.state?.layoutPos as { x?: number; z?: number } | undefined
  const own = sent && (!pos || (pos.x === sent.x && pos.z === sent.z))
  return JSON.stringify(own ? { ...r.state, layoutPos: undefined } : r.state ?? {})
}
/** The store holds an edit of the room, or one is `kept` on the device. */
const edited = (id: string, kept: () => boolean) => (useRoomStore.getState().roomId === id && useRoomStore.getState().isDirty) || kept()
/** Resolves once there is none, and none is on its way. */
async function unedited(id: string, kept: () => boolean) {
  for (;;) {
    await saveSettled(`room:${id}`, 60_000)
    if (!edited(id, kept)) return
    await new Promise<void>((done) => {
      const stop = useRoomStore.subscribe((s, prev) => { if (s.roomId !== prev.roomId || s.isDirty !== prev.isDirty) { stop(); done() } })
    })
  }
}

/** Not needed, or not wanted any more: it is not offered again, and is gone from the server when it can be. */
export function dropDraft(draftId: string) {
  if (useRoomStore.getState().draftId === draftId) useRoomStore.getState().setDraftId(null)
  void deleteDraftRoom(draftId).catch(() => undefined)
}

/** A sign-out waits for it (useSignOut), with all that goes between its requests: a wall typed while a save was on its
 *  way was sent after the sign-out, and lost (709-2). Not as `room:<id>`, which `unedited` waits for itself. */
const underWay = (done: Promise<unknown>) => saveBegan({ projectId: 'wizard', writer: '', done, handOver() {} })

/** The room last saved by a wizard, and those saves: they may be on their way after it is left. */
// A new hand-off can start before the previous draft's POST has finished.
const pendingDrafts = new Map<string, WizardRoom>()
const reading = new Map<string, object>()

export function readingDraft(id: string) {
  const ticket = {}
  reading.set(id, ticket)
  return () => {
    if (reading.get(id) !== ticket) return
    reading.delete(id)
    const previous = pendingDrafts.get(id)
    if (previous?.known) {
      pendingDrafts.delete(id)
      dropDraft(id)
    }
  }
}

// A blank draft adopted by a new wizard has changed hands. Its previous
// creation must not delete the new wizard's edits when it finally settles.
export function adoptBlankDraft(id: string) {
  const older = pendingDrafts.get(id)
  if (older) older.draftId = null
  pendingDrafts.delete(id)
  reading.delete(id)
}

export function finishDraft(id: string) {
  if (reading.has(id)) return
  pendingDrafts.delete(id)
  dropDraft(id)
}

/** Call it before the wizard's own effects: they change the store. */
export function useWizardRoom() {
  const queryClient = useContext(QueryClientContext)
  const ref = useRef<WizardRoom>(null!)
  useEffect(() => {
    ref.current = wizardRoom(queryClient)
    return () => {
      ref.current.left()
      // The room's starting point: the studio's undo stops at it, as with a room loaded (loadRoom).
      useRoomStore.temporal.getState().clear()
    }
  }, [queryClient])
  return {
    /** Taken as a save begins: that save is of this room, whatever is open once it is answered. */
    get current() { return ref.current },
    /** The room's saves, up to the last one asked for. */
    saving(saves: Promise<unknown>) {
      const room = ref.current
      room.saves = saves
      if (room.draftId && !pendingDrafts.has(room.draftId)) {
        const id = room.draftId
        pendingDrafts.set(id, room)
        const settled = () => {
          if (!room.known && pendingDrafts.get(id) === room && room.saves === saves) pendingDrafts.delete(id)
        }
        void saves.then(settled, settled)
      }
      underWay(saves)
    },
    /** What else is sent of it, after its saves. */
    alsoSaves: underWay,
    /** The draft's room was made before this wizard was opened: there is nothing left to resume. */
    finished: (draftId: string) => !!pendingDrafts.get(draftId)?.known,
    /** The draft was loaded again. Its room may be on its way, from the wizard left: this is the same one then, and
     *  saves nothing before it is made (wizard-709-1: it was made twice). */
    resumed(draftId: string): Promise<string | null> | null {
      const room = ref.current
      const earlier = pendingDrafts.get(draftId)
      // By the room's own draft: the store may hold another room's, kept to be offered.
      if (!earlier || earlier === room) return null
      reading.delete(draftId)
      // Keep listening after timeout, but unlock the page and never issue a
      // duplicate POST while the first one can still come back.
      const loaded = wallsOf(useRoomStore.getState())
      room.waitingForCreate = true
      const resume = earlier.saves.then(() => {
        room.waitingForCreate = false
        const { known, now, sentType, ours, offered } = earlier
        if (!known) { pendingDrafts.delete(draftId); return null }
        room.sentType = sentType
        // What that wizard sent is no other device's, though the answer to it was lost; nor is what it kept to be offered.
        room.ours.push(...ours)
        room.sentPosition = earlier.sentPosition
        const draft = readRoomDraft(signedInAs(), known.id)
        const state = draft?.payload.state
        // Only a wall actually loaded into this wizard may be superseded
        // by its later measurements. A matching timestamp alone is not enough.
        if (draft?.editedAt === offered && loaded === JSON.stringify([state?.ceilingHeight, state?.geometry])) {
          room.offered = offered
        }
        room.resumed = true
        room.made(known, now.name)
        // made() itself records the CREATE measurements. A conflicting,
        // unseen local draft must survive a retry against a newer version.
        if (draft && !room.offered) room.ours.length = 0
        room.draftId = null
        pendingDrafts.delete(draftId)
        dropDraft(draftId)
        return known.id
      }, () => { room.waitingForCreate = false; return null })
      let timer: ReturnType<typeof setTimeout>
      const timeout = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 60_000) })
      return Promise.race([resume, timeout]).finally(() => clearTimeout(timer))
    },
    /** "Yangi xona": another one begins here. */
    startOver() {
      ref.current.left()
      keepShelf(useRoomStore.getState().resetRoom)
      ref.current = wizardRoom(queryClient)
    },
  }
}
