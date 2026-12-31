/**
 * Saving on its own, so there is no save button to remember.
 *
 * `changed()` is called on every edit; a save runs once the edits have paused
 * for AUTOSAVE_DELAY_MS — one save per pause, however many edits, and never
 * mid-drag, since a drag keeps the clock restarting. An edit made while a
 * save is in flight is saved by another one after it. A save that fails is
 * tried again by itself every AUTOSAVE_RETRY_MS until one succeeds; the page
 * shows the failure meanwhile. `flush()` saves at once (leaving the room).
 */
import { saveBegan, saveSettled, saveUnderWay } from '@/features/mebel/savesUnderWay'

export const AUTOSAVE_DELAY_MS = 2000
export const AUTOSAVE_RETRY_MS = 30_000

export interface Autosave {
  /** Something was edited. */
  changed(): void
  /** Save now, if anything is waiting to be saved: right after the save in flight, if there is one, and
   *  then even once disposed. */
  flush(): void
  /**
   * Save what is waiting, after any save in flight, and resolve once nothing is left: true when
   * the last save succeeded (or there was nothing to save). Before a reload of the app's own
   * (lib/safeReload): nothing is left for the page's pagehide flush to send a second time.
   */
  settle(): Promise<boolean>
  dispose(): void
}

export function createAutosave(
  /** Resolves true when the save succeeded. */
  save: () => Promise<boolean>,
  { delayMs = AUTOSAVE_DELAY_MS, retryMs = AUTOSAVE_RETRY_MS, room = () => null }: {
    delayMs?: number
    retryMs?: number
    /** The room it saves now. */
    room?: () => string | null | undefined
  } = {},
): Autosave {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending = false
  let saving = false
  let disposed = false
  /** flush() came during a save. */
  let flushed = false
  let current: Promise<void> | null = null
  let lastOk = true

  /** This room left with a save still going (dispose), as savesUnderWay knows it. */
  const leftAs = () => `studio:${room() ?? ''}`
  const clear = () => { if (timer !== null) { clearTimeout(timer); timer = null } }
  const schedule = (ms: number) => { clear(); timer = setTimeout(run, ms) }

  function run(): Promise<void> {
    timer = null
    if (saving) return current ?? Promise.resolve()
    pending = false
    saving = true
    current = (async () => {
      let ok = false
      try {
        // The room was left and opened again: two saves at once would go over the same version, and the
        // server would refuse the later one. (With nothing to wait for, save() is called at once: pagehide.)
        if (!disposed && room() && saveUnderWay(leftAs(), '')) await saveSettled(leftAs())
        ok = await save()
      } catch { ok = false }
      saving = false
      current = null
      lastOk = ok
      const next = flushed && pending
      flushed = false
      if (next) return run()
      if (disposed) return
      if (pending) schedule(delayMs)
      else if (!ok) { pending = true; schedule(retryMs) }
    })()
    return current
  }

  return {
    changed() {
      if (disposed) return
      pending = true
      if (!saving) schedule(delayMs)
    },
    flush() {
      if (disposed || !pending) return
      if (saving) { flushed = true; return }
      clear()
      void run()
    },
    async settle() {
      while (!disposed) {
        if (current) { await current; continue }
        if (!pending) return lastOk
        clear()
        await run()
        // Failed: the retry stays scheduled, and the caller hears it.
        if (!lastOk) return false
      }
      return lastOk
    },
    dispose() {
      disposed = true
      clear()
      // A sign-out waits for what still goes: it removes the edits kept on this device (lib/useSignOut).
      if (current) saveBegan({ projectId: leftAs(), writer: '', done: current, handOver() {} })
    },
  }
}

/** The store fields that are the room: what a save writes. A change to any
 *  other field — a view setting, the dirty flag itself — is not an edit. */
export const ROOM_CONTENT_KEYS = [
  'geometry', 'designState', 'furniture', 'lights', 'electricals', 'surfaces',
  'name', 'ceilingHeight', 'layoutPos', 'plumbing', 'towelRails', 'washers', 'plumbingRiser',
] as const

type RoomContent = Partial<Record<(typeof ROOM_CONTENT_KEYS)[number], unknown>>

export function roomContentChanged(prev: RoomContent, next: RoomContent): boolean {
  return ROOM_CONTENT_KEYS.some((k) => prev[k] !== next[k])
}
