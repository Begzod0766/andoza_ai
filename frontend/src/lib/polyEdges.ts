/**
 * The per-wall transforms of a polygon room's shell (NWallRoomShell): where
 * each wall stands, which way it turns, which of its faces is the room's and
 * which way is out.
 *
 * Which face is the room's comes from the outline's WINDING — the side the
 * inside is on as you walk round it — as lib/wallDefsFromVertices and
 * lib/resizePolygon decide it. It used to be "the face that points toward the
 * centroid", which holds for a rectangle or a plain L but not for a room cut
 * into a staircase: the walls of its middle step face away from the centroid
 * and were drawn inside out ("these walls are flipped").
 */
export interface PolyEdge {
  index: number
  wallId: string
  /** Edge midpoint in centred metres (world XZ, room centred at origin). */
  mx: number; mz: number
  /** Y rotation aligning local +X with the edge direction. */
  yaw: number
  /** Edge length in metres. */
  length: number
  /** Which local face is room-inward (+1 = local +Z, −1 = local −Z). */
  faceDir: 1 | -1
  /** Outward normal (unit, world XZ) — used by the camera-facing cutaway. */
  ox: number; oz: number
  /** How a trim run (skirting, cornice) is mitred at this edge's start
   *  (vertex i) and end (vertex i + 1): `cot(θ / 2)` of the room's interior
   *  angle θ there, which is how far the run's face end moves back along the
   *  wall per metre of depth into the room. 1 at an ordinary 90° inside
   *  corner, −1 at a 270° outside corner (a pillar or a jog sticking into the
   *  room — the face runs PAST the corner to meet its neighbour), 0 on a
   *  straight joint, and between them on a slanted wall. See
   *  `buildTrimGeometry`. */
  mitreStart: number; mitreEnd: number
}

/** Keeps a needle-sharp corner from throwing a run's face metres past it. */
const MAX_MITRE = 4

/** `cot(θ / 2)` for the interior angle θ where edge `a` turns into edge `b`,
 *  walking the outline with winding `w` (+1 CCW). With turn the signed angle
 *  from a to b, θ = π − w·turn, so cot(θ / 2) = tan(w·turn / 2). */
export function mitreFactor(ax: number, az: number, bx: number, bz: number, w: 1 | -1): number {
  const turn = Math.atan2(ax * bz - az * bx, ax * bx + az * bz)
  const k = Math.tan((w * turn) / 2)
  return Math.max(-MAX_MITRE, Math.min(MAX_MITRE, k))
}

/** `centred`: the outline in metres about the room's centre; edge i runs from
 *  vertex i to vertex i + 1 and lines up with `wallIds[i]`. */
export function polyEdges(centred: readonly (readonly [number, number])[], wallIds: readonly string[]): PolyEdge[] {
  const n = centred.length
  let area = 0
  for (let i = 0; i < n; i++) {
    const [x1, z1] = centred[i], [x2, z2] = centred[(i + 1) % n]
    area += x1 * z2 - x2 * z1
  }
  // Inward is (−dz, dx)·w, the wall's local +Z normal times the winding.
  const w: 1 | -1 = area >= 0 ? 1 : -1
  const out: PolyEdge[] = []
  for (let i = 0; i < n; i++) {
    const [x1, z1] = centred[i]
    const [x2, z2] = centred[(i + 1) % n]
    const dx = x2 - x1
    const dz = z2 - z1
    const length = Math.hypot(dx, dz)
    if (length < 0.01) continue
    // Wrapping-group yaw: local +X → edge direction (dx,dz); this maps the
    // wall's local +Z face normal to world (-dz,dx)/length.
    const yaw = Math.atan2(-dz, dx)
    const nx = -dz / length
    const nz = dx / length
    out.push({
      index: i,
      wallId: wallIds[i] ?? String(i),
      mx: (x1 + x2) / 2, mz: (z1 + z2) / 2, yaw, length,
      faceDir: w, ox: -nx * w, oz: -nz * w,
      mitreStart: 1, mitreEnd: 1,
    })
  }
  // Mitres from the neighbouring KEPT edges, so a skipped sliver edge does not
  // leave its neighbours mitred against nothing.
  const dir = (e: PolyEdge) => {
    const [x1, z1] = centred[e.index]
    const [x2, z2] = centred[(e.index + 1) % n]
    return [x2 - x1, z2 - z1] as const
  }
  for (let j = 0; j < out.length && out.length >= 3; j++) {
    const [ax, az] = dir(out[(j - 1 + out.length) % out.length])
    const [bx, bz] = dir(out[j])
    const [cx, cz] = dir(out[(j + 1) % out.length])
    out[j].mitreStart = mitreFactor(ax, az, bx, bz, w)
    out[j].mitreEnd = mitreFactor(bx, bz, cx, cz, w)
  }
  return out
}
