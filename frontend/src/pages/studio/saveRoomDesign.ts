import type { QueryClient } from '@tanstack/react-query'
import { saveSettled } from '@/features/mebel/savesUnderWay'
import { getRoom, RoomChangedError, updateRoom, type Room, type UpdateRoomData } from '@/lib/api'
import { roomCopy, roomCopyStamp } from '@/lib/roomCopyStamp'
import { isOwnSave, type Sent, type ServerRoom } from '@/lib/roomDraft'
import type { RoomType } from '@/lib/roomType'

// A thumbnail upload or a room-type pick also advances updated_at. Only
// rebase across a change outside the fields this particular save replaces,
// or over an earlier save of these edits whose answer never came (`sent`, lib/roomDraft).
export async function saveRoomDesign(base: Pick<Room, 'id' | 'updated_at'> & Partial<Room>, patch: UpdateRoomData, keepalive = false, sent: Sent[] = []): Promise<Room> {
  const copy = roomCopy()
  if (!base.updated_at) throw new RoomChangedError()
  try {
    const data = { ...patch, expected_updated_at: base.updated_at }
    return await (keepalive ? updateRoom(base.id, data, { keepalive }) : updateRoom(base.id, data))
  } catch (error) {
    if (!(error instanceof RoomChangedError)) throw error
    const latest = await getRoom(base.id)
    if (latest.id !== base.id || !latest.updated_at || latest.updated_at === base.updated_at) throw error
    if (!isOwnSave(latest as ServerRoom, sent)) for (const key of Object.keys(patch) as (keyof UpdateRoomData)[]) {
      if (key === 'expected_updated_at') continue
      if (JSON.stringify(latest[key]) !== JSON.stringify(base[key])) throw error
    }
    // The room may have been left, and opened again, by now: that copy is not the one written.
    return updateRoom(base.id, { ...patch, expected_updated_at: latest.updated_at }, { keepalive, copy })
  }
}

/** Of two copies of a room, the one the server made later. */
export function newerRoom(a: Room, b: Room): Room {
  if (Date.parse(a.updated_at ?? '') > Date.parse(b.updated_at ?? '')) return a
  // Scan answers do not advance the design stamp. A late PATCH must not reopen
  // an answered sheet. A genuinely new analysis does need its own review.
  if (!a.room_scan || a.id !== b.id || a.updated_at !== b.updated_at) return b
  const x = a.room_scan, y = b.room_scan
  if (!y) return { ...b, room_scan: x }
  const before = x.finish_status_at ?? '', after = y.finish_status_at ?? ''
  const scan = { ...(before > after ? x : y) }
  if (x.review_done || y.review_done) scan.review_done = true
  if (before === after && (x.finish_review_done || y.finish_review_done)) scan.finish_review_done = true
  return { ...b, room_scan: scan }
}

/** A room just read, for the cache: saved while it was being read, the copy that save made is the newer one, and stays. */
export const sinceRead = (queryClient: QueryClient, read: Room): Room => {
  const kept = queryClient.getQueryData<Room>(['room', read.id])
  return kept ? newerRoom(kept, read) : read
}

/** What a save of the design writes (StudioPage savePayload). */
const DESIGN = ['name', 'ceiling_h', 'geometry', 'state', 'surfaces'] as const
const sameDesign = (a: Room, b: Room) => DESIGN.every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]))
/** The last pick of each room, until it is saved: an earlier one that has to be sent again must not land over it. */
const lastPick = new Map<string, object>()

/**
 * The type picked for a room, sent over the version the store holds. Refused (409), it goes all the same, alone, over
 * the server's latest copy: neither the pick nor what was saved there is lost. The store's stamp follows only if the
 * design there is the one the store has (this tab's own picture for the room's card moves the version too). With
 * another device's design the stamp stays behind, and the next save asks which copy to keep (finding 710-3: it went
 * over that design without a word). Null: another type was picked meanwhile, and goes by itself. `later`: it was
 * picked while this answer was on its way, and is not saved yet.
 */
export async function saveRoomType(
  roomId: string, room_type: RoomType | null, queryClient?: QueryClient,
): Promise<{ saved: Room; later: boolean } | null> {
  const pick = {}
  lastPick.set(roomId, pick)
  const held = () => { const copy = roomCopy(); return copy?.id === roomId ? copy.at : undefined }
  const send = async (...sent: Parameters<typeof updateRoom>) => {
    const saved = await updateRoom(...sent)
    // Counted as a save of the store's copy: a save of the page refused because of it goes again, and asks nothing.
    if (saved?.updated_at && saved.updated_at === held()) roomCopyStamp(roomId).saved(saved.updated_at)
    if (lastPick.get(roomId) === pick) lastPick.delete(roomId)
    return { saved, later: lastPick.has(roomId) }
  }
  for (let left = 3; lastPick.get(roomId) === pick; left--) {
    const over = held()
    const base = queryClient?.getQueryData<Room>(['room', roomId])
    try {
      return await send(roomId, { room_type, ...(over && { expected_updated_at: over }) })
    } catch (error) {
      if (!(error instanceof RoomChangedError) || left === 0) throw error
    }
    const latest = await getRoom(roomId)
    // A save of this page's own may be what came first: the type goes over that one then.
    await saveSettled(`room:${roomId}`)
    if (held() !== over || lastPick.get(roomId) !== pick) continue
    const copy = base && base.updated_at === over && sameDesign(latest, base) ? roomCopy() : false
    try {
      return await send(roomId, { room_type, expected_updated_at: latest.updated_at ?? undefined }, { copy })
    } catch (error) {
      if (!(error instanceof RoomChangedError)) throw error
    }
  }
  return null
}
