/**
 * The edits made on the card of an own model (its price, its kind, where it stands), on their way to the server.
 * One the server has not confirmed stays marked on the shelf (`unsent`, lib/userShelf): the list does not go over
 * it, and it is sent again each time the list is read. A request that failed was lost without a word before.
 */
import { updateUserModel, type UserModelOut } from '@/lib/api'
import { ApiError } from '@/lib/api/client'
import { inTime } from '@/lib/timeLimit'
import { fromRow, serverIdOf, unsentPatch, withoutHad, type EditTimes } from '@/lib/userShelf'
import { useRoomStore } from '@/store/roomStore'
import type { UserFurnitureEntry } from '@/store/types'

/** With no answer by then the edit counts as not sent, or one lost request would hold back all the next. */
export const EDIT_TIMEOUT_MS = 30_000

const entry = (id: string) => useRoomStore.getState().userFurniture.find((e) => e.id === id)
/** Nothing, if it was taken off the shelf meanwhile, or the shelf is another person's now. */
function change(id: string, to: (e: UserFurnitureEntry) => UserFurnitureEntry): void {
  if (entry(id)) useRoomStore.setState((s) => ({ userFurniture: s.userFurniture.map((e) => (e.id === id ? to(e) : e)) }))
}

/**
 * When the last edit of each model that the server has was made here, for every tab of this browser. A second tab
 * may have been opened while an edit waited, and has it waiting too: sent by the first, and another after it, it
 * went over the newer one (K-3 and M-3 of the check of PR #721). One clock: both tabs are of this device.
 */
const HAD_KEY = 'andoza-ai-model-edits'
function readHad(): Record<string, EditTimes | undefined> {
  try { return JSON.parse(localStorage.getItem(HAD_KEY) ?? '{}') ?? {} } catch { return {} }
}
function noteHad(serverId: string, sent: EditTimes): void {
  const had = readHad()
  try { localStorage.setItem(HAD_KEY, JSON.stringify({ ...had, [serverId]: { ...had[serverId], ...sent } })) } catch { /* as with one tab */ }
}

/** The entry with what is still to go of it, if there is any. */
function toSend(id: string): (UserFurnitureEntry & { unsent: EditTimes }) | undefined {
  const e = entry(id), serverId = e && serverIdOf(e)
  if (!e?.unsent || !serverId) return undefined
  const left = withoutHad(e, readHad()[serverId])
  if (left !== e) change(id, () => left)
  return left.unsent && { ...left, unsent: left.unsent }
}

/** The server has read the edit and will not have it, now or later: not a sign-in that ran out or a server too busy. */
const isRefusal = (e: unknown) => e instanceof ApiError && e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status)

/** The models whose edits are being sent, by entry. */
const underWay = new Map<string, Promise<void>>()

/** Sends what is not confirmed of the entry's edits, and what is edited meanwhile after it: two requests at once may
 *  land the wrong way round. What does not arrive waits for the next list. What is refused is not sent again, and
 *  holds back nothing else: edits refused together go one by one. */
export function sendModelEdits(id: string): Promise<void> {
  const before = underWay.get(id)
  if (before) return before
  const sending = (async () => {
    let apart = false
    for (let e = toSend(id); e; e = toSend(id)) {
      const serverId = serverIdOf(e)!, unsent: EditTimes = apart ? Object.fromEntries(Object.entries(e.unsent).slice(0, 1)) : e.unsent
      const patch = unsentPatch({ ...e, unsent })
      let row: UserModelOut | null = null
      try {
        row = await inTime(EDIT_TIMEOUT_MS, (signal) => updateUserModel(serverId, patch, signal))
        noteHad(serverId, unsent)
      } catch (error) {
        if (!isRefusal(error)) return
        if (Object.keys(unsent).length > 1) { apart = true; continue }
      }
      change(id, (x) => { const left = withoutHad(x, unsent); return row ? fromRow(left, row) : left })
    }
  })().finally(() => underWay.delete(id))
  underWay.set(id, sending)
  return sending
}

/** The list was read: the edits of its models that did not arrive before go again, but for those another tab has sent. */
export function resendModelEdits(rows: readonly UserModelOut[]): void {
  const there = new Map(rows.map((r) => [r.id, r])), had = readHad()
  for (const e of useRoomStore.getState().userFurniture) {
    const row = e.unsent && there.get(e.serverId ?? '')
    if (!row) continue
    const left = withoutHad(e, had[row.id])
    if (left !== e) change(e.id, () => fromRow(left, row))
    if (left.unsent) void sendModelEdits(e.id)
  }
}
