/**
 * The room card follows the saved design (spec 2026-12-19-anjan-wallpaper-render, part 3).
 *
 * The card used to be captured only when the 3D view unmounted, or when the mobile app called
 * `window.__captureRoomThumbnail` before closing its WebView. A change saved while the user stayed
 * in 3D and then closed or lost the app left the old room on the card: «Living room» kept a tiled
 * floor and another paper (card 14:57:25, design saved 14:59:46, 2026-12-19).
 *
 * So the open 3D view registers its capture here, and every successful save asks for it: at once
 * the first time, then at most once per `THUMBNAIL_REFRESH_MS`, with one trailing capture so the
 * last saved design is the one on the card. The capture itself keeps its rules (finished stage only).
 */

/** At most one card upload per this long per room while saves keep coming (~300 KB each). */
export const THUMBNAIL_REFRESH_MS = 45_000

interface Registered {
  roomId: string
  capture: () => void
  last: number
  timer: ReturnType<typeof setTimeout> | null
}

let current: Registered | null = null

/** The open 3D view's capture for `roomId`; returns the unregister function. */
export function registerThumbnailCapture(roomId: string, capture: () => void): () => void {
  if (current?.timer) clearTimeout(current.timer)
  const entry: Registered = { roomId, capture, last: -Infinity, timer: null }
  current = entry
  return () => {
    if (entry.timer) clearTimeout(entry.timer)
    if (current === entry) current = null
  }
}

/** A save of `roomId` went through. */
export function noteRoomSaved(roomId: string): void {
  const entry = current
  if (!entry || entry.roomId !== roomId || entry.timer) return
  const wait = entry.last + THUMBNAIL_REFRESH_MS - Date.now()
  const run = () => {
    entry.timer = null
    entry.last = Date.now()
    entry.capture()
  }
  if (wait <= 0) run()
  else entry.timer = setTimeout(run, wait)
}
