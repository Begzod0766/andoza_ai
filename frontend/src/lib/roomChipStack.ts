/**
 * Keeps the rooms' name chips off each other on screen («Siljitish rejimi», phone QA 2026-12-03, new
 * finding). Each chip stands over its own room's centre; framed top-down, a flat's small rooms — a
 * study, a balcony, a box room — sit close enough on a phone that their names covered each other.
 *
 * An overlapping chip moves to the nearest free row inside the viewport. The open room's own chip is
 * placed first; the rest go in screen order, top to bottom. Measured in screen
 * pixels from the DOM, apart from the 3D, so it can be tested without a renderer.
 */

export interface ChipRect {
  id: string
  left: number
  top: number
  width: number
  height: number
  /** Placed before the others: the open room's chip. */
  first?: boolean
}

/** Space left between two stacked chips, px. */
const GAP_PX = 4

/** How far each chip moves vertically in pixels. */
export function stackChips(rects: readonly ChipRect[], bounds?: { top: number; bottom: number }): Record<string, number> {
  const order = [...rects].sort((a, b) => Number(!!b.first) - Number(!!a.first) || a.top - b.top || a.left - b.left)
  const placed: Array<{ left: number; right: number; top: number; bottom: number }> = []
  const out: Record<string, number> = {}
  for (const r of order) {
    const lo = bounds?.top ?? r.top
    const hi = bounds ? bounds.bottom - r.height : Infinity
    const start = Math.max(lo, Math.min(hi, r.top))
    const neighbours = placed.filter(p => r.left < p.right + GAP_PX && p.left < r.left + r.width + GAP_PX)
    // Candidates just above and below each obstacle also handle a stack
    // against the bottom edge, where simply pushing down clips the last row.
    const candidates = [start, ...neighbours.flatMap(p => [p.bottom + GAP_PX, p.top - GAP_PX - r.height])]
    const top = candidates
      .filter(y => y >= lo && y <= hi)
      .sort((a, b) => Math.abs(a - start) - Math.abs(b - start))
      .find(y => neighbours.every(p => y >= p.bottom + GAP_PX || y + r.height + GAP_PX <= p.top)) ?? start
    placed.push({ left: r.left, right: r.left + r.width, top, bottom: top + r.height })
    out[r.id] = top - r.top
  }
  return out
}

/**
 * Measures the chips where they stand, less the shift last given (kept on `data-chip-dy`), and shifts
 * each by its own transform. `rectOf` is the element's bounding box (injectable for tests).
 */
export function applyChipStack(
  els: readonly HTMLElement[],
  rectOf: (el: HTMLElement) => { left: number; top: number; width: number; height: number } = (el) => el.getBoundingClientRect(),
  viewport?: { left: number; top: number; width: number; height: number },
): void {
  const shifts: number[] = []
  const rects = els.map((el, i): ChipRect => {
    const r = rectOf(el)
    const shifted = Number(el.dataset.chipDy ?? 0)
    const origin = r.left - Number(el.dataset.chipDx ?? 0)
    const centre = origin + r.width / 2
    let left = origin
    if (viewport && centre >= viewport.left && centre <= viewport.left + viewport.width) {
      // In a portrait chain, leave the middle of each room free for a
      // tap or drag. Keep both the name and its delete action on screen.
      if (els.length >= 6 && viewport.width < viewport.height &&
          Math.abs(centre - viewport.left - viewport.width / 2) < viewport.width * 0.1) {
        left = centre + 12
      }
      left = Math.max(viewport.left + 8, Math.min(left, viewport.left + viewport.width - r.width - 8))
    }
    shifts.push(Math.round(left - origin))
    return { id: String(i), left, top: r.top - shifted, width: r.width, height: r.height, first: el.dataset.roomChipFirst === 'true' }
  })
  const dy = stackChips(rects, viewport && {
    top: viewport.top + Math.min(116, viewport.height * 0.2),
    bottom: viewport.top + viewport.height - Math.min(68, viewport.height * 0.15),
  })
  els.forEach((el, i) => {
    const d = Math.round(dy[String(i)] ?? 0)
    const dx = shifts[i]
    if (Number(el.dataset.chipDy ?? 0) === d && Number(el.dataset.chipDx ?? 0) === dx) return
    el.dataset.chipDx = String(dx)
    el.dataset.chipDy = String(d)
    el.style.transform = dx ? `translate(${dx}px, ${d}px)` : d ? `translateY(${d}px)` : ''
  })
}
