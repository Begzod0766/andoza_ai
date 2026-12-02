import { pageTrailingClick } from '@/lib/trailingClick'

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
  swallowTrailingClick(x, y)
  return true
}

/**
 * The finger's own click comes after pointerup, once the scrim is gone, and on a phone it lands on
 * whatever is under the finger now: the very button just pressed here. Swallowed once by the page's
 * guard (only a trusted click: the one `click()` above dispatched has gone by), or Undo would take
 * two steps. The next press ends the guard, so it never eats a tap of its own (phone QA #440 K2).
 */
function swallowTrailingClick(x: number, y: number): void {
  pageTrailingClick().arm(Date.now(), { x, y })
}
