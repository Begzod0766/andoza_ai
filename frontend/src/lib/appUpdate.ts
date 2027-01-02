import { useSyncExternalStore } from 'react'
import { workIsOpen } from './safeReload'

/**
 * A new version of the app (a deploy) and what this page does about it. Phone QA 2026-11-24 #12:
 * the studio reloaded on its own after a deploy and lost its undo history and stage. Now:
 *  - a page that already runs the new build (the page comes from the network first) is left alone;
 *  - where no work is open an old page takes the new version at once, as before (nothing to lose);
 *  - in the studio, and wherever a page keeps its work before a reload (lib/safeReload: a /mebel
 *    project), it is only offered: AppUpdateBanner, whose button saves first.
 */
type ReloadReason = 'update' | 'interrupted'
let reason: ReloadReason | null = null
let applyFn: () => void = () => window.location.reload()
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

export const appUpdate = {
  get: (): boolean => reason !== null,
  /** A failed download must never replace a waiting service worker's activation. */
  offer(apply: () => void, next: ReloadReason = 'update'): void {
    if (next === 'interrupted' && reason) return
    applyFn = apply
    if (reason !== next) { reason = next; notify() }
  },
  apply(): void { applyFn() },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  /** For tests. */
  reset(): void {
    applyFn = () => window.location.reload()
    if (reason) { reason = null; notify() }
  },
}

export function useReloadReason(): ReloadReason | null {
  return useSyncExternalStore(appUpdate.subscribe, () => reason, () => null)
}

/** The studio, where the user's work is open. */
export function inStudio(pathname: string = window.location.pathname): boolean {
  return pathname.startsWith('/studio/')
}

/** Work is open that a reload would drop: the studio, or a page that registered with lib/safeReload. */
export function hasOpenWork(pathname: string = window.location.pathname): boolean {
  return inStudio(pathname) || workIsOpen()
}

const ENTRY = /src="([^"]*\/assets\/index-[^"]+\.js)"/

/** The build's entry script named in an index.html (its hash names the build). */
export function entryScriptOf(html: string): string | null {
  return ENTRY.exec(html)?.[1] ?? null
}

function thisPageEntry(doc: Document): string | null {
  for (const s of Array.from(doc.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'))) {
    const src = s.getAttribute('src') ?? ''
    if (/\/assets\/index-[^/]+\.js$/.test(src)) return new URL(src, doc.baseURI).pathname
  }
  return null
}

export type Build = 'current' | 'old' | 'unknown'

/** Whether this page runs the build the server hands out now. Unknown while the server is down. */
export async function buildOf(fetchImpl: typeof fetch = fetch, doc: Document = document): Promise<Build> {
  try {
    const res = await fetchImpl('/', { cache: 'no-store' })
    if (!res.ok) return 'unknown'
    const served = entryScriptOf(await res.text())
    if (!served) return 'unknown'
    const mine = thisPageEntry(doc)
    if (!mine) return 'unknown'
    return new URL(served, doc.baseURI).pathname === mine ? 'current' : 'old'
  } catch {
    return 'unknown'
  }
}

/** The service worker found a new version: `apply` activates it (the page reloads). */
export async function newVersionFound(
  apply: () => void,
  { pathname = window.location.pathname, build = () => buildOf() }: { pathname?: string; build?: () => Promise<Build> } = {},
): Promise<void> {
  const b = await build()
  if (b === 'current') return
  if (!hasOpenWork(pathname)) {
    if (b === 'old') apply()
    return
  }
  appUpdate.offer(apply)
}

/** How often an open page asks which build the server hands out (watchForNewBuild). */
export const BUILD_CHECK_MS = 5 * 60_000
/** Coming back to the front asks at once, but not more often than this. */
export const BUILD_RECHECK_MS = 30_000
/** A cheap local tick (no request) that tells a timer that slept: the app was in the background. */
export const RESUME_TICK_MS = 10_000

/**
 * Notices a new deploy without a service worker: the iOS WebView has none, so onNeedRefresh never
 * came and the studio never offered the update (phone QA 2026-11-28, #405); where there is one,
 * the browser only looks for a new worker on a navigation. Asks the server's index.html every
 * BUILD_CHECK_MS while the page is shown, and at once when the app comes back to the front — not
 * more often than BUILD_RECHECK_MS. The iOS WebView does not always say it is back
 * (visibilitychange; phone QA 2026-11-29, #409: the banner waited for the 5-minute timer), so focus,
 * pageshow and a local tick that slept count too. A newer build: `found` once, then the watch
 * stops. By default that is newVersionFound with a plain reload — at once where no work is open, else
 * offered — keeping an offer the worker already made.
 */
export function watchForNewBuild({
  intervalMs = BUILD_CHECK_MS,
  recheckMs = BUILD_RECHECK_MS,
  tickMs = RESUME_TICK_MS,
  build = () => buildOf(),
  found = (reload: () => void) => { if (!appUpdate.get()) void newVersionFound(reload, { build: async () => 'old' }) },
  reload = () => window.location.reload(),
  now = () => Date.now(),
  doc = document,
  win = window,
}: {
  intervalMs?: number
  recheckMs?: number
  tickMs?: number
  build?: () => Promise<Build>
  found?: (reload: () => void) => void
  reload?: () => void
  now?: () => number
  doc?: Document
  win?: Window
} = {}): () => void {
  let stopped = false
  let checking = false
  let lastCheck = -Infinity
  let lastTick = now()
  const check = async () => {
    if (stopped || checking || doc.visibilityState === 'hidden') return
    checking = true
    lastCheck = now()
    try {
      if ((await build()) === 'old' && !stopped) {
        stop()
        found(reload)
      }
    } finally {
      checking = false
    }
  }
  /** Back to the front: at once, unless it asked a moment ago. */
  const onBack = () => {
    if (doc.visibilityState === 'hidden') return
    if (now() - lastCheck < recheckMs) return
    void check()
  }
  const timer = setInterval(() => { void check() }, intervalMs)
  const tick = setInterval(() => {
    const t = now()
    const slept = t - lastTick > tickMs * 3
    lastTick = t
    if (slept) onBack()
  }, tickMs)
  doc.addEventListener('visibilitychange', onBack)
  win.addEventListener('focus', onBack)
  win.addEventListener('pageshow', onBack)
  function stop() {
    stopped = true
    clearInterval(timer)
    clearInterval(tick)
    doc.removeEventListener('visibilitychange', onBack)
    win.removeEventListener('focus', onBack)
    win.removeEventListener('pageshow', onBack)
  }
  return stop
}
