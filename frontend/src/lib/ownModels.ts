/**
 * The user's own models as the AI design sees them. The catalog knows none of them: what they are and how
 * big comes from the store's shelf, and one that hangs is laid out round where the studio draws it.
 */
import type { CatalogFurniture } from '@/lib/api'
import { MARGIN, WALL_GAP, type ClearZone, type Rect } from '@/lib/aiDesignLayout'
import { ceilingElevationMm, hungDrawnPose, isOnCeiling } from '@/lib/furnitureMount'
import type { FurnitureRole } from '@/lib/furnitureRole'
import { MADE_PLAN_ROLE } from '@/lib/madePiece'
import type { PlacedModel } from '@/lib/madePlaced'
import { isMade } from '@/lib/userShelf'
import { useRoomStore } from '@/store/roomStore'
import type { PlacedFurniture, RoomGeometry } from '@/store/types'

/** An own model: as lib/madePlaced has it, the kind it is filed under, if any, its role when its name does not say it, and
 *  `empty` for one made on /mebel that has nothing to show now: it is nowhere (lib/shownFurniture). */
export interface OwnModel extends PlacedModel { category?: string; role?: FurnitureRole; empty?: true }
export type OwnModels = ReadonlyMap<string, OwnModel>

/** The models on the user's shelf, by id. */
export function shelfModels(): OwnModels {
  const { userFurniture, emptyMade } = useRoomStore.getState()
  const shelf = userFurniture.map((e): [string, OwnModel] => [e.id, { ...e.sizeM, category: e.category, ...(isMade(e) ? { role: MADE_PLAN_ROLE, made: e } : {}) }])
  return new Map([...shelf, ...emptyMade.map((id): [string, OwnModel] => [id, { w: 0, d: 0, h: 0, empty: true }])])
}

/** What the layout reads of a catalog row. */
export type LayoutRow = Pick<CatalogFurniture, 'name_uz' | 'category' | 'footprint_w' | 'footprint_d' | 'height_cm' | 'placement'> & { role?: FurnitureRole }

/** The same of a placed piece the catalog does not have: by its name alone when it is not on the shelf either. */
export function ownRow(f: Pick<PlacedFurniture, 'name'>, model?: OwnModel): LayoutRow {
  const cm = (m?: number) => (m ? m * 100 : null)
  return { name_uz: f.name ?? '', category: model?.category ?? '', footprint_w: cm(model?.w), footprint_d: cm(model?.d), height_cm: cm(model?.h), placement: 'pol', ...(model?.role ? { role: model.role } : {}) }
}

/** How far down a piece on the ceiling hangs when nothing says, metres: as the longest one the shops have. */
const UNKNOWN_DROP_M = 1.2

/** How deep the floor under a piece on a wall is at the least, metres. What stands at a wall is WALL_GAP off it: a
 *  mirror thinner than that would be in nobody's way, and a wardrobe would hide it. */
const WALL_REACH_M = WALL_GAP + MARGIN

/**
 * The floor a design keeps clear under a piece on a wall or the ceiling, with its bottom edge as it is drawn.
 * For the layout only: under a thin piece on a wall it is deeper than the piece (`WALL_REACH_M`). `size` is its
 * drawn footprint and `heightM` its drawn height, when that is known. Null for one on a ceiling of no known height.
 */
export function overheadZone(
  f: PlacedFurniture, size: Rect, heightM: number | undefined, geometry: RoomGeometry, ceilingMm?: number,
): ClearZone & { sillM: number } | null {
  if (isOnCeiling(f)) {
    return ceilingMm ? { kind: 'overhead', wallId: '', rect: size, sillM: ceilingElevationMm((heightM || UNKNOWN_DROP_M) * 1000, ceilingMm) / 1000 } : null
  }
  const drawn = hungDrawnPose(geometry, f, { w: size.w, d: size.d, h: heightM ?? 0 }, ceilingMm ?? Infinity)
  const at = drawn ? { ...size, x: drawn.x / 1000, z: drawn.y / 1000, rotation: drawn.rotation } : size
  const more = Math.max(0, WALL_REACH_M - at.d) // into the room: its back stays at the wall
  const rect = { ...at, x: at.x + Math.sin(at.rotation) * more / 2, z: at.z + Math.cos(at.rotation) * more / 2, d: at.d + more }
  return { kind: 'overhead', wallId: f.wallId ?? '', rect, sillM: (drawn ?? f).elevationMm! / 1000 }
}
