/**
 * Which section of the design panel a ring button opened it for (phone QA 2026-12-07): «Isitish» opens the
 * Montaj panel, where the radiators sit below the electrical points, and the sheet scrolls down to them.
 *
 * A request waits until the section is there to take it: the ring closes and the panel mounts a moment
 * later, or the panel is already open at that stage and the section takes it at once.
 */
export type PanelSection = 'radiator'

let pending: PanelSection | null = null
const listeners = new Set<(s: PanelSection) => void>()

/** Asks the panel to bring `section` into view, now if it is shown, else when it mounts. */
export function requestPanelFocus(section: PanelSection): void {
  pending = section
  listeners.forEach((l) => l(section))
}

/** True once for a request that waited for `section`; the request is used up. */
export function takePanelFocus(section: PanelSection): boolean {
  if (pending !== section) return false
  pending = null
  return true
}

/** Calls `onFocus` for each later request for `section` while subscribed. */
export function onPanelFocus(section: PanelSection, onFocus: () => void): () => void {
  const l = (s: PanelSection) => { if (s === section && takePanelFocus(section)) onFocus() }
  listeners.add(l)
  return () => { listeners.delete(l) }
}
