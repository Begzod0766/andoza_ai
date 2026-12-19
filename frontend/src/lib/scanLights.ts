/**
 * The ceiling lights a room scan counted (`finish_analysis.lights`, spec 2026-12-19-scan-studio) as
 * Studio lights: chandeliers in the middle of the room, along its long side when there are several;
 * spots evenly on a ring this far in from the walls (where a two-level ceiling has them). They are the
 * room's own (`owned`: the estimate leaves them out) and `fromScan`: the review row that placed them takes
 * exactly them away again.
 */
import type { FinishAnalysisLights } from '@/lib/api/rooms'
import type { PlacedLight, RoomGeometry } from '@/store/types'
import { roomModel } from '@/lib/aiDesignLayout'

/** How far in from the walls the spots' ring runs, metres. */
export const SPOT_RING_INSET_M = 0.5
/** More are not drawn: a scan's count is a guess past this (the backend caps at 6 and 60). */
const MAX_CHANDELIERS = 6
const MAX_SPOTS = 60

const count = (v: unknown, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0

/** Points evenly around the rectangle's edge, starting at a corner, in metres. */
function ring(minX: number, maxX: number, minZ: number, maxZ: number, n: number): [number, number][] {
  const w = maxX - minX, d = maxZ - minZ
  const per = 2 * (w + d)
  if (n <= 0 || per <= 0) return []
  const out: [number, number][] = []
  for (let k = 0; k < n; k++) {
    let s = ((k + 0.5) / n) * per
    if (s < w) { out.push([minX + s, minZ]); continue }
    s -= w
    if (s < d) { out.push([maxX, minZ + s]); continue }
    s -= d
    if (s < w) { out.push([maxX - s, maxZ]); continue }
    out.push([minX, maxZ - (s - w)])
  }
  return out
}

/** (x, z) if it is over the room, else the first point over it on the way to (cx, cz), or null. */
function inward(
  x: number, z: number, cx: number, cz: number, over: (x: number, z: number) => boolean,
): [number, number] | null {
  for (let k = 0; k <= 10; k++) {
    const t = k / 10
    const px = x + (cx - x) * t, pz = z + (cz - z) * t
    if (over(px, pz)) return [px, pz]
  }
  return null
}

export function scanLights(
  lights: FinishAnalysisLights | null | undefined, geometry: RoomGeometry, newId: () => string,
): PlacedLight[] {
  const chandeliers = count(lights?.chandeliers, MAX_CHANDELIERS)
  const spots = count(lights?.spots, MAX_SPOTS)
  if (chandeliers + spots === 0 || geometry.walls.length === 0) return []
  const model = roomModel(geometry)
  const { minX, maxX, minZ, maxZ } = model.box
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2
  const alongX = maxX - minX >= maxZ - minZ
  const long = alongX ? maxX - minX : maxZ - minZ
  const over = (x: number, z: number) => model.inside({ x, z, w: 0.1, d: 0.1, rotation: 0 })
  const at = (x: number, z: number) => ({
    xMm: Math.round(x * 1000 + model.offsetMm.x), zMm: Math.round(z * 1000 + model.offsetMm.z),
  })

  const out: PlacedLight[] = []
  for (let k = 0; k < chandeliers; k++) {
    const s = (k + 1) / (chandeliers + 1) * long - long / 2
    const x = alongX ? cx + s : cx, z = alongX ? cz : cz + s
    out.push({ id: newId(), type: 'chandelier', ...at(over(x, z) ? x : cx, over(x, z) ? z : cz), fromScan: true, owned: true })
  }
  const inset = Math.min(SPOT_RING_INSET_M, (maxX - minX) / 4, (maxZ - minZ) / 4)
  for (const [x, z] of ring(minX + inset, maxX - inset, minZ + inset, maxZ - inset, spots)) {
    // A ring point outside a room that is no rectangle (office 24fffda9, six walls turned 61°) is
    // pulled toward the middle until it is over the room: every counted spot is drawn.
    const p = inward(x, z, cx, cz, over)
    if (p) out.push({ id: newId(), type: 'downlight', ...at(p[0], p[1]), fromScan: true, owned: true })
  }
  return out
}
