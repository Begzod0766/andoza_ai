/**
 * The edits made on the card of an own model (its price, its kind, where it stands), on their way to the server.
 * One the server has not confirmed stays marked on the shelf (`unsent`, lib/userShelf): the list does not go over
 * it, and it is sent again each time the list is read. A request that failed was lost without a word before.
 */
import { updateUserModel, type UserModelOut } from '@/lib/api'
import { ApiError } from '@/lib/api/client'
import { inTime } from '@/lib/timeLimit'
import { confirmed, serverIdOf, unsentPatch } from '@/lib/userShelf'
import { useRoomStore } from '@/store/roomStore'

/** With no answer by then the edit counts as not sent, or one lost request would hold back all the next. */
export const EDIT_TIMEOUT_MS = 30_000

const entry = (id: string) => useRoomStore.getState().userFurniture.find((e) => e.id === id)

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
    for (let e = entry(id); e?.unsent?.length; e = entry(id)) {
      const sent = apart ? { ...e, unsent: e.unsent.slice(0, 1) } : e, serverId = serverIdOf(e)
      if (!serverId) return
      try {
        await inTime(EDIT_TIMEOUT_MS, (signal) => updateUserModel(serverId, unsentPatch(sent), signal))
      } catch (error) {
        if (!isRefusal(error)) return
        if (sent.unsent!.length > 1) { apart = true; continue }
      }
      if (!entry(id)) return // taken off the shelf meanwhile, or the shelf is another person's now
      useRoomStore.setState((s) => ({ userFurniture: s.userFurniture.map((x) => (x.id === id ? confirmed(x, sent) : x)) }))
    }
  })().finally(() => underWay.delete(id))
  underWay.set(id, sending)
  return sending
}

/** The list was read: the edits of its models that did not arrive before go again. */
export function resendModelEdits(rows: readonly UserModelOut[]): void {
  const there = new Set(rows.map((r) => r.id))
  for (const e of useRoomStore.getState().userFurniture) if (e.unsent?.length && there.has(e.serverId ?? '')) void sendModelEdits(e.id)
}
