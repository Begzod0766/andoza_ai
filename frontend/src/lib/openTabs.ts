/**
 * Which tabs of this browser have a room open and save its edits, for what each of them keeps on the device
 * (lib/roomDraft): a copy left by a tab that was closed or crashed, or has left the room, is anyone's to go on
 * from; one of a tab still at it is not.
 *
 * Told by the Web Locks API: a lock is the tab's for as long as it lives, and the browser frees it by itself.
 */
import { saveSettled } from '@/features/mebel/savesUnderWay'

/** This page load: a second tab, a duplicated one and the same one reloaded are each another. */
export const thisTab = Math.random().toString(36).slice(2)

const LOCK = 'andoza-ai-tab:'
const locks = () => (typeof navigator === 'undefined' ? undefined : navigator.locks)

/** The rooms open here: on how many pages (one just left may be saving yet), and what lets go of the lock. */
const rooms = new Map<string, { pages: number; free: () => void }>()

function hold(roomId: string): () => void {
  let free = () => {}
  const until = new Promise<void>((done) => { free = done })
  void locks()?.request(`${LOCK}${thisTab}:${roomId}`, () => until).catch(() => undefined)
  return free
}

if (typeof window !== 'undefined') {
  // Let go on the way out: the page a reload brings is to find this one gone.
  window.addEventListener('pagehide', () => rooms.forEach((room) => room.free()))
  // Back from the browser's memory, as it was.
  window.addEventListener('pageshow', (e) => { if (e.persisted) rooms.forEach((room, id) => { room.free = hold(id) }) })
}

/** The other tabs are told that the room is open in this one, until the page that says so is left and its last
 *  save has ended: for a React effect, which that is the end of. */
export function showRoomOpen(roomId: string | undefined): () => void {
  if (!roomId) return () => {}
  const room = rooms.get(roomId) ?? { pages: 0, free: hold(roomId) }
  room.pages++
  rooms.set(roomId, room)
  return () => {
    void saveSettled('studio', 60_000).then(() => {
      if (--room.pages > 0) return
      rooms.delete(roomId)
      room.free()
    })
  }
}

/** The other tabs that have the room open now. None in a browser that cannot tell (Safari before 15.4, plain http). */
export async function otherTabs(roomId: string): Promise<Set<string>> {
  try {
    const { held = [] } = (await locks()?.query()) ?? {}
    return new Set(held.flatMap(({ name }) => {
      const [tab, room] = name?.startsWith(LOCK) ? name.slice(LOCK.length).split(':') : []
      return tab && tab !== thisTab && room === roomId ? [tab] : []
    }))
  } catch {
    return new Set()
  }
}
