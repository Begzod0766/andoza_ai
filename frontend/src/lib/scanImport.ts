/**
 * Owned entries from a room scan (spec 2026-12-09): the scan's matched objects the owner ticked become
 * `owned` furniture / washers at the scanned place. Pure; the store adds them (`importScanItems`).
 */
import type { CatalogFurniture } from '@/lib/api'
import type { ScanMatchItem } from '@/lib/api/rooms'
import type { PlacedFurniture, Washer } from '@/store/types'
import { HANG_CENTRE_MM, hangElevationMm } from '@/lib/furnitureMount'

/** `machine`: a scanned washer the owner marked as a dishwasher (RoomPlan's stored category cannot tell them apart). */
export type ScanPick = { index: number; furnitureId: string | null; machine?: 'dishwasher' }

/**
 * `ceilingMm` is the room's ceiling (a hung piece stays under it). `taken` holds scan indices already in the room (never imported twice). Items without a pick,
 * unrecognised items and furniture with no chosen model are skipped.
 */
export function buildScanEntries(
  items: ScanMatchItem[], picks: ScanPick[], catalog: CatalogFurniture[], newId: () => string,
  taken: ReadonlySet<number> = new Set(), ceilingMm = 2700,
): { furniture: PlacedFurniture[]; washers: Washer[] } {
  const pickOf = new Map(picks.map((p) => [p.index, p]))
  const byId = new Map(catalog.map((c) => [c.id, c]))
  const furniture: PlacedFurniture[] = []
  const washers: Washer[] = []
  for (const it of items) {
    const pick = pickOf.get(it.index)
    if (!pick || taken.has(it.index) || it.kind === 'unrecognised') continue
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
    if (!pick.furnitureId) continue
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
    furniture.push(entry)
  }
  return { furniture, washers }
}
