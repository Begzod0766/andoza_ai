/**
 * Keeps the rooms' name chips off each other on screen («Siljitish rejimi», phone QA 2026-12-03, new
 * finding). Each chip stands over its own room's centre; framed top-down, a flat's small rooms — a
 * study, a balcony, a box room — sit close enough on a phone that their names covered each other.
 *
 * A chip that would cover one already placed goes down to just below it. The open room's own chip is
 * placed first, so it never moves; the rest go in screen order, top to bottom. Measured in screen
 * pixels from the DOM, apart from the 3D, so it can be tested without a renderer.
 */

export interface ChipRect {
  id: string
  left: number
  top: number
  width: number
  height: number
  /** Placed before the others and never moved: the open room's chip. */
  first?: boolean
}

/** Space left between two stacked chips, px. */
const GAP_PX = 4

/** How far down each chip has to go, px, so that none covers another. */
export function stackChips(rects: readonly ChipRect[]): Record<string, number> {
  const order = [...rects].sort((a, b) => Number(!!b.first) - Number(!!a.first) || a.top - b.top || a.left - b.left)
  const placed: Array<{ left: number; right: number; top: number; bottom: number }> = []
  const out: Record<string, number> = {}
  for (const r of order) {
    let top = r.top
    // Each pass moves below one chip it covers; a chip can only be pushed past each other one once.
    for (let pass = 0; pass <= placed.length; pass++) {
      const hit = placed.find((p) =>
        r.left < p.right && p.left < r.left + r.width && top < p.bottom && p.top < top + r.height)
      if (!hit) break
      top = hit.bottom + GAP_PX
    }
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
): void {
  const rects = els.map((el, i): ChipRect => {
    const r = rectOf(el)
    const shifted = Number(el.dataset.chipDy ?? 0)
    return { id: String(i), left: r.left, top: r.top - shifted, width: r.width, height: r.height, first: el.dataset.roomChipFirst === 'true' }
  })
  const dy = stackChips(rects)
  els.forEach((el, i) => {
    const d = Math.round(dy[String(i)] ?? 0)
    if (Number(el.dataset.chipDy ?? 0) === d) return
    el.dataset.chipDy = String(d)
    el.style.transform = d ? `translateY(${d}px)` : ''
  })
}
