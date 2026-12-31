/**
 * A saved room's edits kept on this device until the server has them (tashqi tahlil 02, 2026-12-20).
 *
 * The store's own copy (`andoza-ai-room-draft`, zustand persist) is the wizard's: one key for every
 * user and room, and a saved room opened again threw it away. This copy is per account and per room
 * (`andoza-ai-room-draft:<userId>:<roomId>`), holds exactly what the next save would send, and
 * remembers which server copy (`baseUpdatedAt`) the edits were made on. A room opened with a draft
 * newer than the server's copy offers to restore it; the draft goes once a save of it is confirmed.
 * Another account on the same device never reads it (the key), and a sign-out removes them all.
 */
import type { UpdateRoomData } from '@/lib/api/rooms'

/** The prefix of every room draft key, the store's own (wizard) key included. */
export const ROOM_DRAFT_PREFIX = 'andoza-ai-room-draft'
/** Whose drafts this device holds: a sign-in as someone else clears the shared (wizard) one. */
const OWNER_KEY = 'andoza-ai-room-draft-owner'

/** What the next save of the room would send. */
export type RoomDraftPayload = Pick<UpdateRoomData, 'name' | 'ceiling_h' | 'geometry' | 'state' | 'surfaces'>

export interface RoomDraft {
  v: 1
  userId: string
  roomId: string
  /** Always true while kept: a confirmed save removes the draft. */
  isDirty: true
  /** The server copy's `updated_at` the edits were made on (null: never read one). */
  baseUpdatedAt: string | null
  /** When the last edit was kept, ms (this device's clock). */
  editedAt: number
  /** A save of it was refused (409): it is offered back whatever the server's copy is. */
  conflict?: boolean
  /** For opening it with no server copy at hand (offline). */
  apartmentId?: string | null
  roomType?: string | null
  payload: RoomDraftPayload
}

/** When this tab's last edit of a room was made, ms. Outlives the studio page, whose edits a save may go
 *  on carrying after it is left and opened again. */
export const lastRoomEditAt = { current: 0 }

export function roomDraftKey(userId: string, roomId: string): string {
  return `${ROOM_DRAFT_PREFIX}:${userId}:${roomId}`
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readRoomDraft(userId: string | null | undefined, roomId: string | null | undefined): RoomDraft | null {
  const ls = storage()
  if (!ls || !userId || !roomId) return null
  try {
    const raw = ls.getItem(roomDraftKey(userId, roomId))
    if (!raw) return null
    const d = JSON.parse(raw) as RoomDraft
    // The key is the account's; the body is checked too, so a copied value never crosses over.
    if (d?.v !== 1 || d.userId !== userId || d.roomId !== roomId || !d.payload) return null
    return d
  } catch {
    return null
  }
}

/** Keeps the room's edits. False when the device would not take them (storage full, private mode). */
export function writeRoomDraft(
  userId: string, roomId: string, baseUpdatedAt: string | null, payload: RoomDraftPayload,
  { editedAt = Date.now(), conflict, apartmentId, roomType }: {
    editedAt?: number; conflict?: boolean; apartmentId?: string | null; roomType?: string | null
  } = {},
): boolean {
  const ls = storage()
  if (!ls) return false
  const prev = conflict === undefined ? readRoomDraft(userId, roomId) : null
  const draft: RoomDraft = {
    v: 1, userId, roomId, isDirty: true, baseUpdatedAt, editedAt, payload,
    ...((conflict ?? prev?.conflict) ? { conflict: true } : {}),
    ...(apartmentId !== undefined ? { apartmentId } : {}),
    ...(roomType !== undefined ? { roomType } : {}),
  }
  try {
    ls.setItem(roomDraftKey(userId, roomId), JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

/** A save of the kept edits was refused (409): they are offered back whatever the server's copy is. */
export function markRoomDraftConflict(userId: string | null | undefined, roomId: string | null | undefined): void {
  const d = readRoomDraft(userId, roomId)
  if (d) writeRoomDraft(d.userId, d.roomId, d.baseUpdatedAt, d.payload, { ...d, conflict: true })
}

/**
 * The server has the room as of an edit made at `upTo` (ms): the draft goes, unless it holds a later
 * edit (made while that save was on its way), which still has to be saved — over that save, made at `savedAt`.
 */
export function clearRoomDraft(
  userId: string | null | undefined, roomId: string | null | undefined, upTo = Infinity, savedAt?: string | null,
): void {
  const ls = storage()
  if (!ls || !userId || !roomId) return
  const d = readRoomDraft(userId, roomId)
  if (d && d.editedAt > upTo) {
    if (savedAt) writeRoomDraft(userId, roomId, savedAt, d.payload, d)
    return
  }
  try { ls.removeItem(roomDraftKey(userId, roomId)) } catch { /* nothing to do */ }
}

/** Every room draft on this device, the shared (wizard) one included: on sign-out. */
export function clearAllRoomDrafts(): void {
  const ls = storage()
  if (!ls) return
  const keys: string[] = []
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i)
    if (k && (k === ROOM_DRAFT_PREFIX || k.startsWith(`${ROOM_DRAFT_PREFIX}:`) || k === OWNER_KEY)) keys.push(k)
  }
  for (const k of keys) {
    try { ls.removeItem(k) } catch { /* nothing to do */ }
  }
}

/**
 * The device is now `userId`'s. Returns true when it held someone else's drafts, which are gone then
 * (the per-room ones are keyed by account and could stay, but the shared wizard one could not).
 */
export function claimRoomDrafts(userId: string): boolean {
  const ls = storage()
  if (!ls) return false
  let owner: string | null = null
  try { owner = ls.getItem(OWNER_KEY) } catch { /* unreadable: treated as none */ }
  if (owner === userId) return false
  if (owner) clearAllRoomDrafts()
  try { ls.setItem(OWNER_KEY, userId) } catch { /* nothing to do */ }
  return owner != null
}

function sameJson(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  } catch {
    return false
  }
}

/**
 * Whether a room opened with `draft` kept offers it back. Yes when the draft holds something the
 * server's copy does not, and is newer than it: the server copy is still the one the edits were
 * made on, or was saved before the last edit. A refused (409) save is offered back whatever the
 * server holds, so a conflict never loses it. A draft the server already has (a save on the way out
 * that landed but was never confirmed) is not.
 */
export function shouldOfferDraft(
  draft: RoomDraft | null,
  server: { updated_at?: string | null; state?: unknown; name?: string | null } | null | undefined,
): boolean {
  if (!draft || !server) return false
  if (sameJson(draft.payload.state, server.state) && (draft.payload.name ?? null) === (server.name ?? draft.payload.name ?? null)) {
    return false
  }
  if (draft.conflict) return true
  const serverAt = server.updated_at ?? null
  if (draft.baseUpdatedAt != null && draft.baseUpdatedAt === serverAt) return true
  const serverMs = serverAt ? Date.parse(serverAt) : NaN
  return Number.isFinite(serverMs) ? draft.editedAt > serverMs : true
}
