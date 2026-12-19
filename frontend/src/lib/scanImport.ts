/**
 * Owned entries from a room scan (spec 2026-12-09): the scan's matched objects the owner ticked become
 * `owned` furniture / washers at the scanned place. Pure; the store adds them (`importScanItems`).
 */
import type { CatalogFurniture } from '@/lib/api'
import type { ScanMatchItem } from '@/lib/api/rooms'
import type { PlacedFurniture, ScanBox, Washer } from '@/store/types'
import { HANG_CENTRE_MM, hangElevationMm } from '@/lib/furnitureMount'

/** The scan objects a line stands for: a desk row joined from several tables stands for all of them. */
export function scanIndicesOf(it: Pick<ScanMatchItem, 'index' | 'merged_from'>): number[] {
  return it.merged_from?.length ? it.merged_from : [it.index]
}

/** Is any scan object of this line already in the room? */
export function isTaken(it: Pick<ScanMatchItem, 'index' | 'merged_from'>, taken: ReadonlySet<number>): boolean {
  return taken.has(it.index) || scanIndicesOf(it).some((i) => taken.has(i))
}

/** `machine`: a scanned washer the owner marked as a dishwasher (RoomPlan's stored category cannot tell them apart).
 *  `box`: a piece with no model picked, kept as a plain box of its scanned size (a `generic` line). */
export type ScanPick = { index: number; furnitureId: string | null; machine?: 'dishwasher'; box?: true }

/** A scanned piece as a plain box of its scanned size, where the scan saw it. */
export function scanBoxOf(it: ScanMatchItem, id: string): ScanBox {
  return {
    id, scanIndex: it.index, xMm: it.x_mm, yMm: it.y_mm, rotation: it.rotation,
    widthMm: Math.round(it.size_m.width * 1000), depthMm: Math.round(it.size_m.depth * 1000),
    heightMm: Math.round(it.size_m.height * 1000), category: it.category,
  }
}

/**
 * `ceilingMm` is the room's ceiling (a hung piece stays under it). `taken` holds scan indices already in the room (never imported twice). Items without a pick,
 * unrecognised items and furniture with no chosen model are skipped (a `box` pick becomes a plain box).
 */
export function buildScanEntries(
  items: ScanMatchItem[], picks: ScanPick[], catalog: CatalogFurniture[], newId: () => string,
  taken: ReadonlySet<number> = new Set(), ceilingMm = 2700,
): { furniture: PlacedFurniture[]; washers: Washer[]; boxes: ScanBox[] } {
  const pickOf = new Map(picks.map((p) => [p.index, p]))
  const byId = new Map(catalog.map((c) => [c.id, c]))
  const furniture: PlacedFurniture[] = []
  const washers: Washer[] = []
  const boxes: ScanBox[] = []
  for (const it of items) {
    const pick = pickOf.get(it.index)
    if (!pick || isTaken(it, taken) || it.kind === 'unrecognised') continue
    if (it.kind === 'washer' || it.kind === 'kitchen_sink') {
      if (it.wall_id === null || it.position_mm === null) continue
      washers.push({
        id: newId(), wallId: it.wall_id, positionMm: it.position_mm, owned: true, scanIndex: it.index,
        ...(it.kind === 'kitchen_sink' ? { kind: 'kitchen_sink' as const } : {}),
        ...(it.kind === 'washer' && pick.machine === 'dishwasher'
          ? { kind: 'dishwasher' as const, widthMm: (it.size_m.width < 0.5 ? 450 : 600) as 450 | 600 }
          : {}),
      })
      continue
    }
    if (!pick.furnitureId) {
      if (pick.box && it.size_m.width > 0 && it.size_m.depth > 0 && it.size_m.height > 0) boxes.push(scanBoxOf(it, newId()))
      continue
    }
    const row = byId.get(pick.furnitureId)
    const choice = [it.match, ...it.alternatives].find((p) => p?.furniture_id === pick.furnitureId)
    const placement = row?.placement ?? choice?.placement
    const entry: PlacedFurniture = {
      id: newId(), furniture_id: pick.furnitureId, x: it.x_mm, y: it.y_mm, rotation: it.rotation,
      owned: true, scanIndex: it.index, name: row?.name_uz ?? choice?.name,
      ...(it.scale ? { scaleOverride: it.scale } : {}),
    }
    if (placement === 'devor') {
      if (!it.wall_id) continue // a hung piece with no wall would stand on the floor
      const hCm = row?.height_cm ?? choice?.height_cm
      entry.wallId = it.wall_id
      entry.elevationMm = hangElevationMm(HANG_CENTRE_MM, (hCm ?? 80) * 10, ceilingMm)
    }
    const fw = row?.footprint_w ?? choice?.footprint_w
    const fd = row?.footprint_d ?? choice?.footprint_d
    if (it.merged_from?.length && placement !== 'devor' && fw && fd) {
      furniture.push(...alongRow(entry, it, Math.max(fw, fd) * 10, newId))
      continue
    }
    furniture.push(entry)
  }
  return { furniture, washers, boxes }
}

/** Most copies of one desk laid along a joined row. */
const MAX_ROW_COPIES = 12

/**
 * A desk row joined from several scanned tables (backend room_scan_extras.merge_table_rows) as copies
 * of the chosen desk laid end to end along it, as many as fit its length (at least one), evenly
 * spaced over it. The row's long side is `size_m.width`; its front faces (sin r, cos r), so its length
 * runs along (cos r, -sin r). Each copy is the owner's own and names the row's scan index.
 */
export function alongRow(entry: PlacedFurniture, it: ScanMatchItem, modelLenMm: number, newId: () => string): PlacedFurniture[] {
  const rowMm = it.size_m.width * 1000
  const n = Math.max(1, Math.min(MAX_ROW_COPIES, Math.round(rowMm / Math.max(modelLenMm, 1))))
  if (n === 1) return [entry]
  const pitch = rowMm / n
  const ax = Math.cos(it.rotation)
  const az = -Math.sin(it.rotation)
  return Array.from({ length: n }, (_, k) => {
    const s = (k + 0.5 - n / 2) * pitch
    return { ...entry, id: k === 0 ? entry.id : newId(), x: Math.round(entry.x + ax * s) + 0, y: Math.round(entry.y + az * s) + 0 }
  })
}
