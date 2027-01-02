import { apiGeometryToStoreGeometry } from '@/lib/apiRoomGeometry'
import type { RoomPayload, RoomPayloadGeometry } from '@/store/types'

/** All of a room that a save of its walls writes over, to tell one copy from another by. */
export interface Measures { ceiling: number; walls: unknown }

/**
 * In the store's own millimetres and words, so that what only the server writes is no difference: ids of its own for
 * the openings, null for what was not sent, the lengths of a drawn room taken from its outline, and the outline of
 * four walls that came without one (backend RoomGeometry._normalize_polygon). Not the floor of a scan: a save without
 * one leaves it (keep_scanned_floor), and it goes with an outline that is changed.
 */
export function measures({ ceiling_h, geometry }: { ceiling_h?: unknown; geometry?: RoomPayload['geometry'] }): Measures {
  const { floorPolygon: _, ...room } = apiGeometryToStoreGeometry(geometry && outlined(geometry), () => '') ?? {}
  return { ceiling: Number(ceiling_h ?? 0) * 1000, walls: room }
}

function outlined(g: RoomPayloadGeometry): RoomPayloadGeometry {
  if (g.vertices || g.walls?.length !== 4) return g
  const [a, b] = g.walls.map((w) => w.length)
  return { ...g, vertices: [[0, 0], [a, 0], [a, b], [0, b]] }
}

/** The server keeps a ceiling to the centimetre, and a length to the millimetre. */
const CEILING_MM = 5.001
const LENGTH_MM = 1
/** Numbers, and no lengths. */
const EXACT = new Set(['sashes', 'openAngle'])

export const sameMeasures = (a: Measures, b: Measures): boolean =>
  Math.abs(a.ceiling - b.ceiling) <= CEILING_MM && alike(a.walls, b.walls)

function alike(a: unknown, b: unknown, key = ''): boolean {
  if (typeof a === 'number' && typeof b === 'number' && !EXACT.has(key)) return Math.abs(a - b) <= LENGTH_MM
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((k) => alike((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], k))
}
