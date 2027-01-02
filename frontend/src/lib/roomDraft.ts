/**
 * A saved room's edits kept on this device until the server has them (tashqi tahlil 02, 2026-12-20).
 *
 * The store's own copy (`andoza-ai-room-draft`, zustand persist) is the wizard's: one key for every
 * user and room, and a saved room opened again threw it away. This copy is per account, per room and per
 * open tab (`andoza-ai-room-draft:<userId>:<roomId>:<tab>`, as a /mebel project's, features/mebel/projectDraft),
 * holds exactly what the next save would send, and remembers which server copy (`baseUpdatedAt`) the edits
 * were made on. A room opened with a draft that differs from the server's copy offers to restore it; the draft
 * goes once a save of it is confirmed, or the server is seen to have it. Another account on the same device never reads it (the key), and a sign-out
 * removes them all.
 *
 * A tab writes, marks and clears its own only: with one copy for them all, a save of one tab removed what
 * another one had not managed to save (finding 2 of 2027-01-02). What a tab closed or crashed left, or one that
 * has left the room, is offered to whichever opens the room next, and is that one's once restored (takeRoomDraft).
 */
import type { UpdateRoomData } from '@/lib/api/rooms'
import { leftOutOf, type LeftOut } from '@/lib/draftPictures'
import { otherTabs, thisTab } from '@/lib/openTabs'
import { measures, sameMeasures, type Measures } from '@/lib/roomMeasures'
import { textMark } from '@/lib/textMark'
import { persistableDesignState } from '@/store/utils/designStateHelpers'
import type { DesignState, RoomPayload } from '@/store/types'

/** The prefix of every room draft key, the store's own (wizard) key included. */
export const ROOM_DRAFT_PREFIX = 'andoza-ai-room-draft'
/** Whose drafts this device holds: a sign-in as someone else clears the shared (wizard) one. */
const OWNER_KEY = 'andoza-ai-room-draft-owner'
/** How many saves sent without an answer are remembered. */
const MAX_SENT = 20

/** What the next save of the room would send. */
export type RoomDraftPayload = Pick<UpdateRoomData, 'name' | 'ceiling_h' | 'geometry' | 'state' | 'surfaces'>

/** What was sent, kept to know it again in the server's copy: a mark of all but the walls, and those as they are, for
 *  the server rounds them (lib/roomMeasures). */
export interface Sent { mark: string; walls: Measures }

export interface RoomDraft {
  v: 1
  userId: string
  roomId: string
  /** The tab that wrote it (part of the key). None: kept before there was a copy per tab. */
  writer?: string
  /** Always true while kept: a confirmed save removes the draft. */
  isDirty: true
  /** The server copy's `updated_at` the edits were made on (null: never read one). */
  baseUpdatedAt: string | null
  /** When the last edit was kept, ms (this device's clock). */
  editedAt: number
  /** A save of it was refused (409), and the person has not picked a copy yet. */
  conflict?: boolean
  /** The saves sent from it that had no answer (the page was closing, the connection broke): the server may have any
   *  one of them. */
  sent?: Sent[]
  /** Builds through #723 kept only a boolean. Never infer which save it was. */
  legacySent?: boolean
  /** The pictures the payload is without, being too big for this device. */
  leftOut?: LeftOut
  /** For opening it with no server copy at hand (offline). */
  apartmentId?: string | null
  roomType?: string | null
  payload: RoomDraftPayload
}

/** When this tab's last edit of a room was made, ms. Outlives the studio page, whose edits a save may go
 *  on carrying after it is left and opened again. */
export const lastRoomEditAt = { current: 0 }

const keyOf = (userId: string, roomId: string, writer?: string) =>
  `${ROOM_DRAFT_PREFIX}:${userId}:${roomId}${writer ? `:${writer}` : ''}`
/** This tab's. */
export const roomDraftKey = (userId: string, roomId: string): string => keyOf(userId, roomId, thisTab)

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** What this tab keeps of the room. */
export function readRoomDraft(userId: string | null | undefined, roomId: string | null | undefined): RoomDraft | null {
  const ls = storage()
  return ls && userId && roomId ? read(ls, roomDraftKey(userId, roomId), userId, roomId) : null
}

function read(ls: Storage, key: string, userId: string, roomId: string): RoomDraft | null {
  try {
    const raw = ls.getItem(key)
    if (!raw) return null
    const d = JSON.parse(raw) as Omit<RoomDraft, 'sent'> & { sent?: Sent[] | boolean }
    // The key is the account's; the body is checked too, so a copied value never crosses over.
    if (d?.v !== 1 || d.userId !== userId || d.roomId !== roomId || key !== keyOf(userId, roomId, d.writer) || !d.payload) return null
    if (!Array.isArray(d.sent)) {
      if (d.sent === true) d.legacySent = true
      delete d.sent
    }
    return d as RoomDraft
  } catch {
    return null
  }
}

/** The room's drafts of every other tab, closed or open, the newest first. */
function draftsOfOthers(userId: string, roomId: string): RoomDraft[] {
  const ls = storage()
  if (!ls) return []
  const shared = keyOf(userId, roomId)
  const keys = keysOf(ls, (k) => k === shared || (k.startsWith(`${shared}:`) && k !== roomDraftKey(userId, roomId)))
  return keys.flatMap((k) => read(ls, k, userId, roomId) ?? []).sort((a, b) => b.editedAt - a.editedAt)
}

/** Keeps the room's edits. False when the device would not take them (storage full, private mode). */
export function writeRoomDraft(
  userId: string, roomId: string, baseUpdatedAt: string | null, payload: RoomDraftPayload,
  { editedAt = Date.now(), conflict, sent, legacySent, leftOut, apartmentId, roomType }: {
    editedAt?: number; conflict?: boolean; sent?: Sent[]; legacySent?: boolean; leftOut?: LeftOut; apartmentId?: string | null; roomType?: string | null
  } = {},
): boolean {
  const ls = storage()
  if (!ls) return false
  const prev = conflict === undefined || sent === undefined ? readRoomDraft(userId, roomId) : null
  const unanswered = [...new Map((sent ?? prev?.sent)?.map((s) => [JSON.stringify(s), s])).values()].slice(-MAX_SENT)
  const draft: RoomDraft = {
    v: 1, userId, roomId, writer: thisTab, isDirty: true, baseUpdatedAt, editedAt, payload,
    ...((conflict ?? prev?.conflict) ? { conflict: true } : {}),
    ...((legacySent || prev?.legacySent) && !sent ? { legacySent: true } : {}),
    ...(unanswered.length ? { sent: unanswered } : {}),
    ...(leftOut ? { leftOut } : {}),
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

/** What became of a save of the kept edits: refused (409), or answered (`sent`: those without an answer yet). */
export function markRoomDraft(
  userId: string | null | undefined, roomId: string | null | undefined, marks: Pick<RoomDraft, 'conflict' | 'sent'>,
): void {
  const d = readRoomDraft(userId, roomId)
  if (d) writeRoomDraft(d.userId, d.roomId, d.baseUpdatedAt, d.payload, { ...d, ...marks })
}

/**
 * The server has the room as of an edit this tab made at `upTo` (ms): its draft goes, unless it holds a later
 * edit (made while that save was on its way), which still has to be saved — over that save, made at `savedAt`.
 */
export function clearRoomDraft(
  userId: string | null | undefined, roomId: string | null | undefined, upTo = Infinity, savedAt?: string | null,
): void {
  const ls = storage()
  if (!ls || !userId || !roomId) return
  const d = readRoomDraft(userId, roomId)
  if (d && d.editedAt > upTo) {
    if (savedAt) writeRoomDraft(userId, roomId, savedAt, d.payload, { ...d, sent: [] })
    return
  }
  try { ls.removeItem(roomDraftKey(userId, roomId)) } catch { /* nothing to do */ }
}

/** Whether a draft read before is on the device still, whichever tab's it is. */
export function isRoomDraftKept({ userId, roomId, writer }: RoomDraft): boolean {
  const ls = storage()
  return !!ls && read(ls, keyOf(userId, roomId, writer), userId, roomId) !== null
}

/** Refused, or on the server after all: whichever tab's it is, it goes. */
export function dropRoomDraft({ userId, roomId, writer }: RoomDraft): void {
  try { storage()?.removeItem(keyOf(userId, roomId, writer)) } catch { /* nothing to do */ }
}

/**
 * A draft restored in this tab is its own from now on, made on the copy of `baseUpdatedAt`. Moved, never kept
 * twice: a full storage has no room for two. False when it stays where it was.
 */
export function takeRoomDraft(d: RoomDraft, baseUpdatedAt: string | null): boolean {
  const ls = storage()
  const from = keyOf(d.userId, d.roomId, d.writer)
  let left: string | null = null
  try { left = ls?.getItem(from) ?? null } catch { /* unreadable: there is nothing to move */ }
  if (d.writer !== thisTab) dropRoomDraft(d)
  if (writeRoomDraft(d.userId, d.roomId, baseUpdatedAt, d.payload, { ...d, conflict: false })) return true
  if (left !== null) try { ls?.setItem(from, left) } catch { /* it fitted before */ }
  return false
}

type Offer = (draft: RoomDraft) => void

/** Whether a room opened on the server's `copy` (null: it could not be read) is to ask about `d`, which goes if not. */
function worthAsking(d: RoomDraft, copy: ServerRoom | null): boolean {
  if (!copy || shouldOfferDraft(d, copy)) return true
  dropRoomDraft(d)
  return false
}

/**
 * Offers the edits left on this device that no tab is saving, for a room opened on `copy`: this tab's own, of its
 * page left before, at once; else those of a tab that is not at the room any more (offerLeftDraft).
 */
export function offerRoomDraft(userId: string | null | undefined, roomId: string, copy: ServerRoom | null, offer: Offer): void {
  const own = readRoomDraft(userId, roomId)
  if (own && worthAsking(own, copy)) offer(own)
  else if (userId) offerLeftDraft(userId, roomId, copy, offer)
}

/** Offers the newest draft left by a tab that has not the room open, as soon as it is known which have. The ones after it
 *  wait for its answer, or for the next time. */
export function offerLeftDraft(userId: string, roomId: string, copy: ServerRoom | null, offer: Offer): void {
  if (!draftsOfOthers(userId, roomId).length) return
  void otherTabs(roomId).then((open) => {
    const closed = draftsOfOthers(userId, roomId).filter((d) => !d.writer || !open.has(d.writer))
    const left = closed.find((d) => worthAsking(d, copy))
    if (left) offer(left)
  })
}

/**
 * The server's copy of a room, as just read or saved: what other tabs left that it holds goes. Kept until the
 * room is opened again, it would be asked about once someone has changed the room on from it, and no one could
 * tell then that it was not lost. This tab's own goes as its save is confirmed.
 */
export function dropSavedDrafts(userId: string | null | undefined, copy: ServerRoom & { id: string }): void {
  if (userId) draftsOfOthers(userId, copy.id).filter((d) => !shouldOfferDraft(d, copy)).forEach(dropRoomDraft)
}

const keysOf = (ls: Storage, which: (key: string) => boolean): string[] =>
  Array.from({ length: ls.length }, (_, i) => ls.key(i)).filter((k): k is string => k !== null && which(k))

/** Every room draft on this device, the shared (wizard) one included: on sign-out. */
export function clearAllRoomDrafts(): void {
  const ls = storage()
  if (!ls) return
  for (const k of keysOf(ls, (key) => key === ROOM_DRAFT_PREFIX || key.startsWith(`${ROOM_DRAFT_PREFIX}:`) || key === OWNER_KEY)) {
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

export interface ServerRoom {
  updated_at?: string | null
  ceiling_h?: unknown
  geometry?: unknown
  state?: unknown
  name?: string | null
  surfaces?: unknown
}

/** The same whatever the order of the keys: the server keeps `state` as JSONB, and gives them back in an order
 *  of its own. */
const jsonOf = (v: unknown): string => JSON.stringify(v ?? null, (_, x: unknown) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)
export function sameJson(a: unknown, b: unknown): boolean {
  try {
    return jsonOf(a) === jsonOf(b)
  } catch {
    return false
  }
}

const designOf = (state: unknown) => {
  const design = (state as { designState?: DesignState } | null | undefined)?.designState
  return design?.wallCoverings ? design : undefined
}
/** A room's state as a draft has it: without the pictures too big for this device. */
function asKept(state: unknown): unknown {
  const design = designOf(state)
  return design ? { ...(state as object), designState: persistableDesignState(design) } : state
}

/** Those pictures. */
const bigPictures = (state: unknown): LeftOut | undefined => {
  const design = designOf(state)
  return design && leftOutOf(design)
}

/** A save of the room, as it is known again: the same for what was sent, for the server's copy of it, and for a draft
 *  of it (`leftOut`: the pictures that one is without). */
export function sentOf(room: Omit<ServerRoom, 'updated_at'>, leftOut?: LeftOut): Sent {
  const { name, state, surfaces, ceiling_h, geometry } = room
  return {
    mark: textMark(jsonOf([name ?? null, asKept(state) ?? null, surfaces ?? {}, leftOut ?? bigPictures(state) ?? null])),
    walls: measures({ ceiling_h, geometry: geometry as RoomPayload['geometry'] }),
  }
}
const isAmong = (sent: Sent[] | undefined, one: () => Sent): boolean => {
  if (!sent?.length) return false
  const { mark, walls } = one()
  return sent.some((s) => s.mark === mark && sameMeasures(s.walls, walls))
}
/** Whether the server's `copy` is one of the saves `sent` from here without an answer: this person's own work, and
 *  nobody else's. */
export const isOwnSave = (copy: ServerRoom, sent: Sent[] | undefined): boolean => isAmong(sent, () => sentOf(copy))

/** The pictures a draft is without are those the server has, and lie as they do there: none was taken off or put in
 *  another's place. Of a draft from before they were noted nobody can tell. */
const samePictures = ({ writer, leftOut, payload }: RoomDraft, server: ServerRoom): boolean =>
  !writer || sameJson(leftOut ?? bigPictures(payload.state), bigPictures(server.state))

/**
 * Whether a room opened with `draft` kept offers it back: when it holds something the server's copy does not.
 * The times are not asked. A copy saved after the edit may be another device's, which never had it, and the
 * edit was dropped without a word then (finding 3 of 2027-01-02).
 */
export function shouldOfferDraft(draft: RoomDraft | null, server: ServerRoom | null | undefined): boolean {
  if (!draft || !server) return false
  const { name, state, surfaces } = draft.payload
  const same = sameJson(asKept(state), asKept(server.state))
    && samePictures(draft, server)
    && (name ?? null) === (server.name ?? name ?? null)
    // A product picked for a wall or the floor may be there alone. None picked is none, however it is written.
    && (surfaces === undefined || server.surfaces === undefined || sameJson(surfaces ?? {}, server.surfaces ?? {}))
  return !same
}

/**
 * What is known of a draft asked about, for a room opened on the server's `copy` (null: it could not be read).
 * `changed`: somebody saved the room since the edits were made, and restoring goes over that. Told by the copy's own
 * stamp, not by the clocks of two machines, and not of a copy that is an earlier save of these very edits. With no copy
 * at hand, by a save of them refused. `maybeSaved`: they may have been in the server's copy before it was changed: they
 * were sent, as they are. With the copy they were made on still there, or that earlier save, they never arrived.
 */
export function draftStanding(d: RoomDraft, copy: ServerRoom | null | undefined): { changed: boolean; maybeSaved: boolean } {
  const changed = copy ? copy.updated_at !== d.baseUpdatedAt && !isOwnSave(copy, d.sent) : !!d.conflict
  // One with no writer is from before this was noted.
  return { changed, maybeSaved: (changed || !copy) && (!!d.legacySent || !d.writer || isAmong(d.sent, () => sentOf(d.payload, d.leftOut))) }
}
