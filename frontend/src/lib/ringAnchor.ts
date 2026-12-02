/** The least room, in px, a surface ring's buttons keep from the screen's side edges. */
export const RING_EDGE_MARGIN = 16

/**
 * Where a surface ring (SurfaceRadialMenu) is centred: the tap point, moved in from the edges so the
 * ring is on screen. Sideways it goes by the buttons actually shown — how far each reaches from the
 * centre at its angle and size — plus RING_EDGE_MARGIN; a fixed `radius + btn/2` let a five-button
 * ring's end button touch the edge (prod QA #453: the left wall's «Boshqalar» was cut). Up and down
 * it keeps room for the arc above and the title below, as it did.
 */
export function ringAnchor({ x, y, vw, vh, radius, btn, slots }: {
  x: number
  y: number
  vw: number
  vh: number
  radius: number
  btn: number
  /** Each shown button's angle (degrees, -90 straight up) and scale. */
  slots: readonly { deg: number; scale: number }[]
}): { ax: number; ay: number } {
  let left = btn / 2
  let right = btn / 2
  for (const s of slots) {
    const dx = radius * Math.cos((s.deg * Math.PI) / 180)
    const half = (btn * s.scale) / 2
    left = Math.max(left, half - dx)
    right = Math.max(right, dx + half)
  }
  const lo = left + RING_EDGE_MARGIN
  const hi = vw - right - RING_EDGE_MARGIN
  // A screen too narrow for the ring: centre it rather than favour one edge.
  const ax = lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, x))
  const ay = Math.max(radius + btn + 24, Math.min(vh - btn, y))
  return { ax, ay }
}
