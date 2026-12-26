export interface Rect { x0: number; x1: number; y0: number; y1: number }

/** Cut a hole out of one solid piece, leaving up to four disjoint rectangles. */
function subtract(rect: Rect, hole: Rect): Rect[] {
  const { x0, x1, y0, y1 } = rect
  const left = Math.max(x0, hole.x0)
  const right = Math.min(x1, hole.x1)
  const bottom = Math.max(y0, hole.y0)
  const top = Math.min(y1, hole.y1)
  if (!(left < right && bottom < top)) return [rect]

  const pieces: Rect[] = []
  if (x0 < left) pieces.push({ x0, x1: left, y0, y1 })
  if (top < y1) pieces.push({ x0: left, x1: right, y0: top, y1 })
  if (y0 < bottom) pieces.push({ x0: left, x1: right, y0, y1: bottom })
  if (right < x1) pieces.push({ x0: right, x1, y0, y1 })
  return pieces
}

/** Subtract the union of every hole, including openings stacked at the same X. */
export function subtractRectangles(rect: Rect, holes: readonly Rect[]): Rect[] {
  let pieces = [rect]
  for (const hole of holes) pieces = pieces.flatMap((piece) => subtract(piece, hole))
  return pieces
}
