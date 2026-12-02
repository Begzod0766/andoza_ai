import { tapNote } from '@/lib/tapDebug'

/**
 * The click that trails a tap on a dismissed overlay.
 *
 * A tap is pointerdown, pointerup, then `click`. The ring's backdrop closes
 * on pointerup, so by the time the click is dispatched the backdrop is gone —
 * and on a phone the browser aims that click at whatever is under the finger
 * NOW: the wall the ring was opened on, which opens it again. A mouse's
 * click goes to the element that was pressed, now detached, so desktop
 * never saw it. "One tap open, one tap close the same wall" is this.
 *
 * The guard swallows exactly one click, if it arrives soon after a
 * dismissal; a deliberate tap later goes through. A new press ends the window
 * at once: the trailing click always comes before the next pointerdown, so
 * after one there is nothing left to swallow but that press's own click — the
 * first tap after a ring closed on empty space was being eaten (phone QA #440 K2).
 *
 * And only a click where the dismissing tap was: the trailing click lands under
 * the finger that made it. iOS often never sends it (the backdrop it was aimed at
 * is gone), so the guard stays armed until the next press — and a tap soon after
 * another can reach the page as a bare click, its pointerdown late or missing
 * (#414). A tap within about a second of a ring closing was lost that way, on the
 * lock, the stage pill, the floor (phone QA #441 K2).
 */

/** How long after a dismissal a click still counts as its trailing one. */
export const TRAILING_CLICK_MS = 400

/** How far from the dismissing tap a click still counts as its trailing one (CSS px). */
export const TRAILING_CLICK_PX = 32

export interface TapPoint { x: number; y: number }

export interface TrailingClickGuard {
  /** A dismissal just happened (now, ms), by a tap at `at` when it was one. */
  arm(now: number, at?: TapPoint): void
  /** Whether this click (now, ms; at `at`) is the trailing one — true once per arming. */
  shouldSwallow(now: number, at?: TapPoint): boolean
  /** A new press began: whatever trailed the dismissal has gone by. */
  pressed(): void
}

export function createTrailingClickGuard(): TrailingClickGuard {
  let armedAt: number | null = null
  let armedWhere: TapPoint | null = null
  return {
    arm(now, at) { armedAt = now; armedWhere = at ?? null },
    shouldSwallow(now, at) {
      if (armedAt === null) return false
      const soon = now - armedAt >= 0 && now - armedAt < TRAILING_CLICK_MS
      // Elsewhere is a new tap; with no position on either side, time alone decides.
      const there = !armedWhere || !at || Math.hypot(at.x - armedWhere.x, at.y - armedWhere.y) <= TRAILING_CLICK_PX
      armedAt = null
      armedWhere = null
      return soon && there
    },
    pressed() { armedAt = null; armedWhere = null },
  }
}

/**
 * A guard listening on `target` (the window) in the capture phase, before
 * react-three-fiber or any button sees the click. Only the browser's own click
 * is swallowed (`isReal`): a scripted one — lib/tapThrough handing a tap on to
 * the button under a ring's scrim — is the press itself.
 */
export function installTrailingClickGuard(
  target: EventTarget,
  isReal: (e: Event) => boolean = (e) => e.isTrusted,
  onSwallow?: () => void,
): TrailingClickGuard {
  const guard = createTrailingClickGuard()
  target.addEventListener('pointerdown', () => guard.pressed(), true)
  target.addEventListener('click', (e) => {
    if (!isReal(e)) return
    const m = e as MouseEvent
    const at = typeof m.clientX === 'number' ? { x: m.clientX, y: m.clientY } : undefined
    if (!guard.shouldSwallow(Date.now(), at)) return
    onSwallow?.()
    e.stopImmediatePropagation()
    e.stopPropagation()
    e.preventDefault()
  }, true)
  return guard
}

let shared: TrailingClickGuard | null = null

/**
 * The page's one guard: armed by a ring's dismissal (useSurfaceRadialMenu) and
 * by a tap handed on to a button (lib/tapThrough), so the finger's own click
 * is swallowed once and never twice.
 */
export function pageTrailingClick(): TrailingClickGuard {
  if (!shared) {
    shared = typeof window === 'undefined'
      ? createTrailingClickGuard()
      : installTrailingClickGuard(window, undefined, () => tapNote('click-swallowed', 'the click trailing a dismissed ring'))
  }
  return shared
}
