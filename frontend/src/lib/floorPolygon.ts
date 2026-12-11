/**
 * RoomPlan's floor outline (iOS 17 `CapturedRoom.floors`) for a scanned room.
 *
 * The API's `geometry.floor_polygon` (metres, the frame of `vertices`) is the
 * floor as the scan measured it. The walls are still drawn from `vertices`;
 * the floor and the ceiling slab, their area, and the laid pattern's clip
 * follow this outline instead — an L-shaped room whose wall loop was traced
 * badly keeps its real floor. The server only stores one that lines up with
 * the walls (backend app/services/floor_polygon.py).
 *
 * It belongs to the outline it was measured with. The store keeps that
 * outline beside it, and once the user moves a wall (the vertices change) the
 * scanned floor no longer fits the room: it stops counting, the walls are the
 * floor again, and it is not sent back — the server drops it the same way.
 */
import type { RoomGeometry, ScannedFloor } from '@/store/types'

type Pt = [number, number]

/** The API's outline (metres) → the store's (mm), tied to [verticesMm]. */
export function apiFloorToStore(
  floorM: readonly (readonly [number, number])[] | null | undefined,
  verticesMm: readonly Pt[] | undefined,
): ScannedFloor | undefined {
  if (!floorM || floorM.length < 3 || !verticesMm || verticesMm.length < 3) return undefined
  return {
    points: floorM.map(([x, z]) => [Math.round(x * 1000), Math.round(z * 1000)] as Pt),
    vertices: verticesMm.map(([x, z]) => [x, z] as Pt),
  }
}

function sameOutline(a: readonly Pt[], b: readonly Pt[]): boolean {
  return a.length === b.length && a.every(([x, z], i) => x === b[i][0] && z === b[i][1])
}

/** The scanned floor (mm), or null when there is none or the outline has moved. */
export function scannedFloorOutline(
  geometry: Pick<RoomGeometry, 'vertices' | 'floorPolygon'>,
): Pt[] | null {
  const floor = geometry.floorPolygon
  if (!floor || floor.points.length < 3 || !geometry.vertices) return null
  return sameOutline(floor.vertices, geometry.vertices) ? floor.points : null
}

/** What goes back to the API (metres), only while it still counts. */
export function storeFloorToApi(
  geometry: Pick<RoomGeometry, 'vertices' | 'floorPolygon'>,
): Pt[] | undefined {
  const points = scannedFloorOutline(geometry)
  return points ? points.map(([x, z]) => [x / 1000, z / 1000] as Pt) : undefined
}

/**
 * The scanned floor in the polygon shell's frame: metres, centred on the
 * same point ([cxM], [czM]) the shell centres the walls on — so it sits
 * exactly where the walls do. Null when the walls are the floor.
 */
export function centredFloorOutline(
  geometry: Pick<RoomGeometry, 'vertices' | 'floorPolygon'>,
  cxM: number,
  czM: number,
): Pt[] | null {
  const points = scannedFloorOutline(geometry)
  return points ? points.map(([x, z]) => [x / 1000 - cxM, z / 1000 - czM] as Pt) : null
}

/** Shoelace area, mm², of the scanned floor; null when the walls are the floor. */
export function scannedFloorAreaMm2(
  geometry: Pick<RoomGeometry, 'vertices' | 'floorPolygon'>,
): number | null {
  const pts = scannedFloorOutline(geometry)
  if (!pts) return null
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i]
    const [x2, z2] = pts[(i + 1) % pts.length]
    a += x1 * z2 - x2 * z1
  }
  return Math.abs(a) / 2
}
