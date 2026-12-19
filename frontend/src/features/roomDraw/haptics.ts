/**
 * A short buzz when a wall locks straight or the room closes.
 *
 * Inside the Andoza mobile app (a WebView) the page asks the app through the
 * `AndozaHaptic` channel, the same way `AndozaAuthGate` / `AndozaStudioTour`
 * talk to it — iOS WebViews have no `navigator.vibrate`. In a browser that has
 * one (Android Chrome) it vibrates; elsewhere it does nothing.
 */
export type HapticKind = 'snap' | 'close' | 'wall' | 'reject'

const PATTERN: Record<HapticKind, number | number[]> = {
  snap: 8,
  wall: 12,
  close: [14, 40, 22],
  reject: [30, 30, 30],
}

export function haptic(kind: HapticKind): void {
  try {
    const channel = (window as unknown as { AndozaHaptic?: { postMessage(m: string): void } }).AndozaHaptic
    if (channel) { channel.postMessage(kind); return }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(PATTERN[kind])
  } catch {
    // Haptics are a nicety; never let them break drawing.
  }
}
