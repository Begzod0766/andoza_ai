/**
 * Hands a tap that landed on a dismiss-scrim on to the control under it (phone QA 2026-12-02 W1).
 *
 * A ring menu's scrim catches the tap that closes it, so the first tap on Undo or the stage pill
 * with a ring open only closed the ring: one extra tap every time, and "Undo did nothing". Called
 * once the scrim has closed its menu, this clicks whatever button is under the finger.
 *
 * Only a control is clicked, and only when it is the first thing under the scrim: a tap on the 3D
 * itself just closes the ring as before, rather than opening the next surface's menu.
 *
 * The finger's own trailing click is swallowed once, so the control is pressed exactly once.
 *
 * @returns whether a control was clicked.
 */
export function tapThrough(x: number, y: number, scrim: Element): boolean {
  if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') return false
  const under = document.elementsFromPoint(x, y).find((el) => el !== scrim && !scrim.contains(el))
  const control = under?.closest<HTMLElement>('button, a[href], [role="button"]')
  if (!control || (control as HTMLButtonElement).disabled || control.getAttribute('aria-disabled') === 'true') return false
  control.click()
  swallowTrailingClick()
  return true
}

/** How long after the hand-on the finger's own click still counts as trailing it. */
const TRAILING_MS = 400

/**
 * The finger's own click comes after pointerup, once the scrim is gone, and on a phone it lands on
 * whatever is under the finger now: the very button just pressed here. Swallowed once (only a
 * trusted click: the one `click()` above dispatched has gone by), or Undo would take two steps.
 */
function swallowTrailingClick(): void {
  if (typeof window === 'undefined') return
  const until = Date.now() + TRAILING_MS
  let used = false
  const done = () => { used = true; window.removeEventListener('click', guard, true) }
  function guard(e: Event) {
    if (used || !e.isTrusted) return
    done()
    if (Date.now() > until) return
    e.stopImmediatePropagation()
    e.preventDefault()
  }
  window.addEventListener('click', guard, true)
  setTimeout(done, TRAILING_MS)
}
