/**
 * Keeps iOS WebKit from treating a tap on a dismiss-scrim as a tap of its own (#173).
 *
 * The ring's backdrop closes the ring on pointerup and is gone at once. WebKit's own tap handling
 * for that touch goes on after that: the click it would send has lost its target (no click ever
 * arrives for such a tap), and while it is still settling, the next touch can fail to reach the page
 * at all. Seen in the iOS Simulator (Safari, iOS 26) with the real ring and OrbitControls: now and
 * then a drag started right after the ring closed sent not one pointer or touch event, so the camera
 * stood still, while the same drag a moment later turned it. The page never saw that touch, which is
 * why nothing in the app's own handlers (the controls, the click guard, the double-tap listener —
 * #179, #188, #218) could be the cause.
 *
 * Cancelling the touch's default on the scrim itself tells WebKit there is no tap to finish: no
 * synthetic click, and nothing held back for the next touch. Pointer events are not affected (WebKit
 * sends them before the touch events), so the scrim still closes the ring on pointerup and still turns
 * it. Only touches that land on the scrim itself: a button inside it keeps its click.
 *
 * @returns a function that removes the listeners.
 */
export function nativeTapOff(scrim: HTMLElement): () => void {
  const cancel = (e: TouchEvent) => {
    if (e.target === scrim && e.cancelable) e.preventDefault()
  }
  // Not passive, or preventDefault is ignored. React registers touch listeners as passive.
  scrim.addEventListener('touchstart', cancel, { passive: false })
  scrim.addEventListener('touchend', cancel, { passive: false })
  return () => {
    scrim.removeEventListener('touchstart', cancel)
    scrim.removeEventListener('touchend', cancel)
  }
}
