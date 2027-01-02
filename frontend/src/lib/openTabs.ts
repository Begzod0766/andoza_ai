/**
 * Which tabs of this browser have the app open, for what each of them keeps on the device (lib/roomDraft): a
 * copy left by a tab that was closed or crashed is anyone's to go on from, one of a tab still open is not.
 *
 * Told by the Web Locks API: a lock is the tab's for as long as it lives, and the browser frees it by itself.
 */

/** This page load: a second tab, a duplicated one and the same one reloaded are each another. */
export const thisTab = Math.random().toString(36).slice(2)

const LOCK = 'andoza-ai-tab:'
const locks = () => (typeof navigator === 'undefined' ? undefined : navigator.locks)

let shown = false

/** From now on the other tabs are told that this one is open, until it is closed. */
export function showTabOpen(): void {
  if (shown || !locks()) return
  shown = true
  // Let go on the way out: the page a reload brings is to find this one gone.
  const until = () => new Promise<void>((free) => window.addEventListener('pagehide', () => free(), { once: true }))
  const hold = () => { void locks()?.request(LOCK + thisTab, until).catch(() => undefined) }
  hold()
  // Back from the browser's memory, as it was.
  window.addEventListener('pageshow', (e) => { if (e.persisted) hold() })
}

/** The other tabs open now that have shown it. None in a browser that cannot tell (Safari before 15.4, plain http). */
export async function otherTabs(): Promise<Set<string>> {
  try {
    const { held = [] } = (await locks()?.query()) ?? {}
    return new Set(held.flatMap(({ name }) => (name?.startsWith(LOCK) ? [name.slice(LOCK.length)] : [])).filter((tab) => tab !== thisTab))
  } catch {
    return new Set()
  }
}
