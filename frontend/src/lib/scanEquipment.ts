/**
 * Things a room scan's vision call saw that RoomPlan has no category for — monitors, PC towers, an air
 * conditioner, a ceiling projector, a whiteboard, a TV (spec 2026-12-12, computer classroom 44ef415a).
 *
 * The server places them (`room_scan.finish_analysis.equipment`, backend room_scan_extras) as one box
 * per piece in the scan frame: metres, bbox-min corner of `geometry.vertices` at 0,0, `rotation` the
 * angle of the box's width axis. The scene is centred on the mean of the vertices (as
 * lib/serviceFeatures), and three.js turns about +Y the other way round, hence the minus sign.
 *
 * They are the owner's own («Sizniki»): drawn as plain boxes, never in the store, so never priced.
 */
import type { ScanEquipmentBox, ScanEquipmentType } from '@/lib/api/rooms'
import type { ScanBox } from '@/store/types'

export interface EquipmentMesh {
  type: ScanEquipmentType
  /** Scene position of the box's centre, metres (y is up). */
  x: number
  y: number
  z: number
  width: number
  depth: number
  height: number
  rotationY: number
  color: string
}

/** Dark for screens and the projector, white for the AC and the board, a PC tower's dark grey. */
export const EQUIPMENT_COLORS: Record<ScanEquipmentType, string> = {
  monitor: '#1f2328', pc: '#3a3f45', ac: '#f4f5f6', projector: '#2b2f33', whiteboard: '#fbfbf8', tv: '#15171a',
  radiator: '#f1f1ef', desk: '#55585d',
}

const TYPES = new Set<string>(Object.keys(EQUIPMENT_COLORS))
const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function equipmentMeshes(
  equipment: readonly ScanEquipmentBox[] | null | undefined,
  verticesMm: readonly (readonly [number, number])[] | null | undefined,
  ceilingM?: number,
): EquipmentMesh[] {
  if (!equipment?.length) return []
  const n = verticesMm?.length ?? 0
  const cx = n ? verticesMm!.reduce((s, [x]) => s + x, 0) / n / 1000 : 0
  const cz = n ? verticesMm!.reduce((s, [, z]) => s + z, 0) / n / 1000 : 0
  const out: EquipmentMesh[] = []
  for (const b of equipment) {
    if (!b || !TYPES.has(b.type) || ![b.x, b.y, b.width, b.depth, b.height, b.elevation].every(ok)) continue
    if (b.width <= 0 || b.depth <= 0 || b.height <= 0) continue
    let bottom = Math.max(0, b.elevation)
    // A ceiling lowered in the Studio since the scan: the piece stays under it.
    if (ok(ceilingM) && ceilingM > 0) bottom = Math.min(bottom, Math.max(0, ceilingM - b.height))
    out.push({
      type: b.type, x: b.x - cx, y: bottom + b.height / 2, z: b.y - cz,
      width: b.width, depth: b.depth, height: b.height,
      rotationY: -(ok(b.rotation) ? b.rotation : 0), color: EQUIPMENT_COLORS[b.type],
    })
  }
  return out
}

/** «18 monitor, 1 konditsioner»: how many of each type, in the order the types first come. A drawn
 *  desk is not something the model found, so it is not counted. */
export function equipmentSummary(
  equipment: readonly ScanEquipmentBox[] | null | undefined,
): { type: ScanEquipmentType; label: string; count: number }[] {
  const out: { type: ScanEquipmentType; label: string; count: number }[] = []
  for (const b of equipment ?? []) {
    if (!b || !TYPES.has(b.type) || b.type === 'desk') continue
    const row = out.find((r) => r.type === b.type)
    if (row) row.count += 1
    else out.push({ type: b.type, label: b.label, count: 1 })
  }
  return out
}

/** A scanned piece with no catalog model (designState.scanBoxes): a warm neutral grey, plainly a stand-in. */
export const SCAN_BOX_COLOR = '#c9c4bb'

/** The plain boxes of designState.scanBoxes in the scene: x/y are scene millimetres like a placed
 *  piece's, turned the way a placed piece is; a ceiling lowered since keeps them under it. */
export function scanBoxMeshes(boxes: readonly ScanBox[] | null | undefined, ceilingM?: number): Omit<EquipmentMesh, 'type'>[] {
  const out: Omit<EquipmentMesh, 'type'>[] = []
  for (const b of boxes ?? []) {
    if (!b || ![b.xMm, b.yMm, b.widthMm, b.depthMm, b.heightMm].every(ok)) continue
    if (b.widthMm <= 0 || b.depthMm <= 0 || b.heightMm <= 0) continue
    let height = b.heightMm / 1000
    if (ok(ceilingM) && ceilingM > 0) height = Math.min(height, ceilingM)
    out.push({
      x: b.xMm / 1000, y: height / 2, z: b.yMm / 1000,
      width: b.widthMm / 1000, depth: b.depthMm / 1000, height,
      rotationY: ok(b.rotation) ? b.rotation : 0, color: SCAN_BOX_COLOR,
    })
  }
  return out
}
