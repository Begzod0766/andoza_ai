import { CUT_EDGE_M } from '@/pages/studio/three-d/constants'
import { polyEdges, type PolyEdge } from './polyEdges'

export type CutOutline = readonly (readonly [number, number])[]

/**
 * Outer footprint of the architectural section, in centred metres.
 * Use the same winding and skipped slivers as the wall shell. Each corner is
 * shared by the base, wall caps and top rim, even at a re-entrant angle.
 * Keep one result per input vertex so an original edge index still works.
 */
export function roomCutOutline(
  points: CutOutline, amount = CUT_EDGE_M, edges: readonly PolyEdge[] = polyEdges(points, []),
): [number, number][] {
  const outer: [number, number][] = points.map(([x, z]) => [x, z])
  if (edges.length < 3) return outer
  // A recess narrower than two cuts would turn inside out. Limit the
  // offset both at its back and at its mouth, where the same walls end.
  const widths = edges.map((edge, i) => {
    const prev = edges[(i + edges.length - 1) % edges.length]
    const inset = Math.max(0, -edge.mitreStart)
    return inset > 0 ? Math.min(amount, 0.48 * Math.min(prev.length, edge.length) / inset) : amount
  })
  for (let i = 0; i < edges.length; i++) {
    const before = (i + edges.length - 1) % edges.length
    const edge = edges[i], prev = edges[before]
    const mx = prev.ox + edge.ox, mz = prev.oz + edge.oz
    const length = Math.hypot(mx, mz)
    if (length < 1e-6) continue
    // Bound acute spikes to four widths.
    const width = Math.min(widths[before], widths[i], widths[(i + 1) % edges.length])
    const scale = width / Math.max(length * 0.25, mx * edge.ox + mz * edge.oz)
    // Move a duplicated vertex along with the first non-degenerate edge
    // after it. There is no extra face between two identical corners.
    for (let j = edge.index; j !== prev.index; j = (j + points.length - 1) % points.length) {
      outer[j] = [points[j][0] + mx * scale, points[j][1] + mz * scale]
    }
  }
  return outer
}
