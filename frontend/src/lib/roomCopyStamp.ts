/**
 * `updated_at` of the server copy the store last took or wrote, kept outside the studio page
 * (mobile QA 2026-11-21, #359). The estimate is its own page, so going there unmounts the studio:
 * a ref in the page started empty on the way back, the same copy fetched again was loaded over the
 * store, and that cleared the undo history. Kept for one room: another room's stamp reads as none.
 *
 * It also tells one copy from another (the check of PR #705): the room opened again after another one
 * is a new copy in the store, without the edits of the page left, whose saves may still be on their way.
 * Such a save says nothing about the new copy.
 */
import type { LeftOut } from '@/lib/draftPictures'
import type { Sent } from '@/lib/roomDraft'

interface Copy {
  id: string
  at: string
  /** How many saves of this copy the server took. */
  saves: number
  /** The edits left on this device were put back in it: every save sent before holds less than it. */
  restored?: boolean
  /** They were put back without these, with no copy of the server's at hand. */
  missing?: LeftOut
  /** The saves of it that had no answer: the server may have one of them. */
  sent?: Sent[]
}
let last: Copy | null = null
/** Answers may come out of order: a copy is never taken back to an earlier save. */
const later = (a: string, b: string) => (Date.parse(a) > Date.parse(b) ? a : b)

export interface RoomCopyStamp {
  /** Set when the store takes a copy: another one from then on. */
  current: string | null
  /** The store took another copy since this page's. */
  readonly replaced: boolean
  /** The page on screen has the store: whichever copy is there is its own, whoever marked it. */
  follow(): void
  readonly saves: number
  /** The store's copy was saved, and is the server's as of `at`. With nothing edited in it (`over`: the
   *  version it was sent over), the same goes for another copy taken of that version since. */
  saved(at: string | null | undefined, over?: string | null): void
  /** The edits left on this device are the store's again, on the server's copy of `at`, but for the pictures `missing`. */
  restore(at: string | null, missing?: LeftOut): void
  readonly missing: LeftOut | undefined
  /** Those are in the store too now. */
  found(): void
  /** Saves of the copy that had no answer, for a draft kept later (lib/roomDraft): the wizard's, or the studio's with
   *  nothing edited yet. */
  sent: Sent[]
}

export function roomCopyStamp(roomId: string | undefined): RoomCopyStamp {
  const held = () => (roomId != null && last?.id === roomId ? last : null)
  let mine = held()
  const take = (at: string | null, restored?: boolean, missing?: LeftOut) => {
    if (roomId != null) last = mine = at == null ? null : { id: roomId, at, saves: 0, restored, missing }
  }
  return {
    get current() { return held()?.at ?? null },
    set current(at) { take(at) },
    get replaced() { return held() !== mine },
    follow() { mine = held() },
    get saves() { return held()?.saves ?? 0 },
    saved(at, over) {
      const copy = held()
      if (!at || !copy || !(copy === mine || copy.restored || copy.at === over)) return
      copy.at = later(copy.at, at)
      copy.saves += 1
      copy.sent = undefined
    },
    restore(at, missing) { take(at, true, missing) },
    get missing() { return held()?.missing },
    found() { const copy = held(); if (copy) copy.missing = undefined },
    get sent() { return held()?.sent ?? [] },
    set sent(sent) { const copy = held(); if (copy) copy.sent = sent },
  }
}

/** The copy in the store, for `noteOwnRoomWrite`: as the write begins. */
export const roomCopy = () => last

/**
 * This tab wrote room `roomId` and the server answered with `at`. The stamp follows only when it is
 * that room's: the studio holds it, and must not refuse its own next save because of this tab's own
 * write (tashqi tahlil 01, 2026-12-20). Another room's write changes nothing, and neither does one that
 * began on another copy of this room, or is of none the store has had (`false`).
 */
export function noteOwnRoomWrite(roomId: string, at: string, copy: Copy | null | false = last): void {
  if (copy !== false && last?.id === roomId && (last === copy || last.restored)) last.at = later(last.at, at)
}
