/**
 * Room geometry for the hand-drawn room (`/scan/draw`).
 *
 * The drawing keeps ONE source of truth: the corner list in plan millimetres
 * (`[x, z]`, z pointing down the screen — the same plan frame as
 * `RoomGeometry.vertices`) plus whether the outline is closed. Walls are
 * derived from it, never stored beside it, so a wall can't disagree with the
 * corners it runs between. That is the same model the rest of the app uses:
 * `RoomGeometry.vertices` + one `Wall` per edge (`W1..Wn`), which
 * `NWallRoomShell` builds the 3D room from and the estimate measures.
 *
 * Everything here is pure and in millimetres — no pixels, no React.
 */
import type { RoomPayload, RoomPayloadGeometry } from '@/store/types'

export type Pt = { x: number; z: number }

/** One wall of the drawing: corner `index` → corner `index + 1`. */
export interface DrawWall {
  index: number
  startPoint: Pt
  endPoint: Pt
  /** mm */
  length: number
  /** Radians, `atan2(dz, dx)` in the plan frame (0 = pointing right, π/2 = down). */
  angle: number
}

export interface Outline {
  vertices: Pt[]
  closed: boolean
}

/** Shortest wall the drawing accepts, mm — the same 0.30 m floor the mobile app used. */
export const MIN_WALL_MM = 300
/** Longest wall the server accepts is < 25 m. */
export const MAX_WALL_MM = 24_900

export const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.z - a.z)

/** The walls of an outline: n − 1 for an open chain, n once it is closed. */
export function wallsOf({ vertices, closed }: Outline): DrawWall[] {
  const n = vertices.length
  const count = closed ? n : Math.max(0, n - 1)
  const out: DrawWall[] = []
  for (let i = 0; i < count; i++) {
    const a = vertices[i]
    const b = vertices[(i + 1) % n]
    out.push({
      index: i,
      startPoint: a,
      endPoint: b,
      length: dist(a, b),
      angle: Math.atan2(b.z - a.z, b.x - a.x),
    })
  }
  return out
}

/** Shoelace area of a closed outline, mm² (always ≥ 0). */
export function areaMm2(vertices: Pt[]): number {
  let s = 0
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i]
    const b = vertices[(i + 1) % vertices.length]
    s += a.x * b.z - b.x * a.z
  }
  return Math.abs(s) / 2
}

export function perimeterMm(outline: Outline): number {
  return wallsOf(outline).reduce((s, w) => s + w.length, 0)
}

export function bounds(vertices: Pt[]) {
  const xs = vertices.map((v) => v.x)
  const zs = vertices.map((v) => v.z)
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minZ = Math.min(...zs), maxZ = Math.max(...zs)
  return { minX, maxX, minZ, maxZ, width: maxX - minX, depth: maxZ - minZ }
}

/** Proper crossing of segments ab and cd (touching at an end does not count). */
function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x)
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d)
  const EPS = 1e-6
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) &&
      ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true
  // Collinear overlap (a wall folded back on another one) also crosses.
  const onSeg = (p: Pt, q: Pt, r: Pt) =>
    Math.abs(o(p, q, r)) <= EPS &&
    r.x >= Math.min(p.x, q.x) - EPS && r.x <= Math.max(p.x, q.x) + EPS &&
    r.z >= Math.min(p.z, q.z) - EPS && r.z <= Math.max(p.z, q.z) + EPS &&
    dist(r, p) > 1 && dist(r, q) > 1
  return onSeg(c, d, a) || onSeg(c, d, b) || onSeg(a, b, c) || onSeg(a, b, d)
}

/** True when any two non-neighbouring walls of the outline cross. */
export function selfIntersects(outline: Outline): boolean {
  const walls = wallsOf(outline)
  const n = walls.length
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const neighbours = j === i + 1 || (outline.closed && i === 0 && j === n - 1)
      const wi = walls[i], wj = walls[j]
      if (neighbours) {
        // Neighbours share a corner; they only clash if one doubles back over the other.
        const shared = j === i + 1 ? wi.endPoint : wi.startPoint
        const otherI = j === i + 1 ? wi.startPoint : wi.endPoint
        const otherJ = j === i + 1 ? wj.endPoint : wj.startPoint
        const ux = otherI.x - shared.x, uz = otherI.z - shared.z
        const vx = otherJ.x - shared.x, vz = otherJ.z - shared.z
        const cross = ux * vz - uz * vx
        const dot = ux * vx + uz * vz
        if (Math.abs(cross) < 1e-6 * Math.hypot(ux, uz) * Math.hypot(vx, vz) && dot > 0) return true
        continue
      }
      if (segmentsCross(wi.startPoint, wi.endPoint, wj.startPoint, wj.endPoint)) return true
    }
  }
  return false
}

/**
 * Sets wall `index` to exactly `lengthMm`, keeping its start corner and its
 * direction. Which other corners move:
 *  - open chain: every later corner shifts with it, so every other wall keeps
 *    its own length and direction;
 *  - closed room: the far corner moves, and — when the next wall is not
 *    parallel to this one — the corner after it moves too, so that next wall
 *    keeps its length and direction and the one after absorbs the change
 *    (a rectangle stays a rectangle: lengthen the top and the bottom follows).
 * Returns null when the result would be degenerate or cross itself.
 */
export function setWallLength(outline: Outline, index: number, lengthMm: number): Outline | null {
  const { vertices, closed } = outline
  const n = vertices.length
  const walls = wallsOf(outline)
  const wall = walls[index]
  if (!wall || !(lengthMm >= MIN_WALL_MM) || lengthMm > MAX_WALL_MM) return null
  const ux = Math.cos(wall.angle), uz = Math.sin(wall.angle)
  const delta = lengthMm - wall.length
  const shift = (p: Pt): Pt => ({ x: p.x + ux * delta, z: p.z + uz * delta })
  const next = vertices.slice()
  const endIdx = (index + 1) % n
  if (!closed) {
    for (let k = index + 1; k < n; k++) next[k] = shift(vertices[k])
  } else {
    next[endIdx] = shift(vertices[endIdx])
    const afterIdx = (index + 2) % n
    const nextWall = walls[endIdx]
    const parallel = nextWall && Math.abs(Math.sin(nextWall.angle - wall.angle)) < 1e-3
    if (n >= 4 && afterIdx !== index && !parallel) next[afterIdx] = shift(vertices[afterIdx])
  }
  const result = { vertices: next.map(roundPt), closed }
  if (wallsOf(result).some((w) => w.length < MIN_WALL_MM - 0.5) || selfIntersects(result)) return null
  return result
}

/** Moves one corner. Null when a wall would get too short or the outline would cross itself. */
export function moveVertex(outline: Outline, index: number, to: Pt): Outline | null {
  const next = outline.vertices.slice()
  next[index] = roundPt(to)
  const result = { vertices: next, closed: outline.closed }
  if (wallsOf(result).some((w) => w.length < MIN_WALL_MM - 0.5) || selfIntersects(result)) return null
  return result
}

/** Rounds to 0.1 mm so repeated edits don't accumulate float dust. */
export function roundPt(p: Pt): Pt {
  return { x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 }
}

/**
 * The finished outline as the room payload `loadRoom()` takes — the same
 * shape the API returns and LiDAR scans hand over: metres, one `W<i>` wall
 * per edge (never A/B/C/D, which would route it to the legacy rectangle
 * renderer), corners counter-clockwise per `RoomGeometry.vertices`.
 */
export function toRoomPayload(outline: Outline, ceilingM: number): RoomPayload {
  const pts = outline.vertices.map((v) => [v.x, v.z] as [number, number])
  // Trapezoid sum: negative = clockwise on screen (z down); store wants CCW.
  let s = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i]
    const [x2, z2] = pts[(i + 1) % pts.length]
    s += (x2 - x1) * (z2 + z1)
  }
  const ordered = s < 0 ? pts.slice().reverse() : pts
  const walls = ordered.map((p, i) => {
    const q = ordered[(i + 1) % ordered.length]
    return { id: `W${i + 1}`, length: Math.hypot(q[0] - p[0], q[1] - p[1]) / 1000, elements: [] }
  })
  const geometry: RoomPayloadGeometry = {
    walls,
    vertices: ordered.map(([x, z]) => [x / 1000, z / 1000] as [number, number]),
  }
  return { geometry, ceiling_h: ceilingM }
}

/** Distance from p to segment ab. */
function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dz = b.z - a.z
  const L2 = dx * dx + dz * dz
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2))
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t))
}

function inside(p: Pt, vs: Pt[]): boolean {
  let c = false
  for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
    const a = vs[i], b = vs[j]
    if ((a.z > p.z) !== (b.z > p.z) && p.x < a.x + ((p.z - a.z) * (b.x - a.x)) / (b.z - a.z)) c = !c
  }
  return c
}

/**
 * Where to write the room's area: the area centroid when it is well inside the
 * room, otherwise the roomiest interior point on a coarse grid (an L or a U
 * has its centroid near — or outside — the inner corner).
 */
export function labelPoint(vertices: Pt[]): Pt {
  const n = vertices.length
  const clearance = (p: Pt) => Math.min(...vertices.map((v, i) => segDist(p, v, vertices[(i + 1) % n])))
  let a = 0, cx = 0, cz = 0
  for (let i = 0; i < n; i++) {
    const p = vertices[i], q = vertices[(i + 1) % n]
    const f = p.x * q.z - q.x * p.z
    a += f; cx += (p.x + q.x) * f; cz += (p.z + q.z) * f
  }
  const b = bounds(vertices)
  const centroid = a !== 0 ? { x: cx / (3 * a), z: cz / (3 * a) } : { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 }
  const want = Math.min(b.width, b.depth) * 0.25
  if (inside(centroid, vertices) && clearance(centroid) >= want) return centroid
  let best = centroid, bestC = inside(centroid, vertices) ? clearance(centroid) : -1
  const N = 24
  for (let i = 1; i < N; i++) {
    for (let j = 1; j < N; j++) {
      const p = { x: b.minX + (b.width * i) / N, z: b.minZ + (b.depth * j) / N }
      if (!inside(p, vertices)) continue
      const c = clearance(p)
      if (c > bestC) { bestC = c; best = p }
    }
  }
  return best
}
