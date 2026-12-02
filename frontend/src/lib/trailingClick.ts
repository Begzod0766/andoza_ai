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
 */

/** How long after a dismissal a click still counts as its trailing one. */
export const TRAILING_CLICK_MS = 400

export interface TrailingClickGuard {
  /** A dismissal just happened (now, ms). */
  arm(now: number): void
  /** Whether this click (now, ms) is the trailing one — true once per arming. */
  shouldSwallow(now: number): boolean
  /** A new press began: whatever trailed the dismissal has gone by. */
  pressed(): void
}

export function createTrailingClickGuard(): TrailingClickGuard {
  let armedAt: number | null = null
  return {
    arm(now) { armedAt = now },
    shouldSwallow(now) {
      if (armedAt === null) return false
      const trailing = now - armedAt >= 0 && now - armedAt < TRAILING_CLICK_MS
      armedAt = null
      return trailing
    },
    pressed() { armedAt = null },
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
    if (!guard.shouldSwallow(Date.now())) return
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
