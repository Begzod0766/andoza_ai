/** The last time given, for every tab of this browser. */
const KEY = 'andoza-ai-edit-clock'
let last = 0
const kept = (): number => {
  try { return Number(localStorage.getItem(KEY)) || 0 } catch { return 0 }
}

/**
 * When an edit is made, by this device's clock, and always after the edit before it, in whatever tab that was. The
 * clock may have been put back since: by it alone the newer edit would be the older of the two, and be dropped.
 */
export function editTime(): number {
  last = Math.max(Date.now(), last + 1, kept() + 1)
  try { localStorage.setItem(KEY, String(last)) } catch { /* as with one tab */ }
  return last
}
