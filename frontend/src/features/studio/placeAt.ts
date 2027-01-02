/**
 * Adding a piece where the user pointed (spec 2026-12-02, mebel pol va devor halqasida): on the floor
 * where it was tapped, on the wall where it was tapped, or — from the corner menu — a wall piece on the
 * picked wall. A ceiling piece (a chandelier, `placement = 'shift'`) hangs from the ceiling where the
 * ceiling or floor was tapped, or from a menu in the middle of the room. The geometry is lib/furnitureMount's; this reads the open room from the store.
 */
import i18n from '@/i18n'
import { nanoid } from 'nanoid'
import { useRoomStore } from '@/store/roomStore'
import type { FurniturePlacement } from '@/lib/furnitureCatalog'
import type { CatalogFurniture } from '@/lib/api'
import type { UserFurnitureEntry } from '@/store/types'
import { inferRole, placementRole, type FurnitureRole } from '@/lib/furnitureRole'
import { MADE_WALL_BOTTOM_MM, madeRole } from '@/lib/madePiece'
import { shownFurniture } from '@/lib/shownFurniture'
import { isMade } from '@/lib/userShelf'
import { roomModel } from '@/lib/aiDesignLayout'
import {
  HANG_CENTRE_MM, alongOnWallMm, ceilingSpotAtMm, fitsInRoom, floorSpotAtMm, freeHangAlongMm, hangElevationMm, hungPose, hungSolid, wallObstacleSolids,
} from '@/lib/furnitureMount'
import { roomRiser } from '@/lib/plumbingRuns'
import { riserKeepClear } from '@/lib/bathroomBoxes'
import { effectiveRoomType } from '@/lib/roomType'
import { showToast } from '@/components/ui/Toast'
import { isSharedDoor, nextFurnitureSpot, placedFurnitureBoxes, placementGeometry } from './nextFurnitureSpot'

/** A model picked from a menu: what placing it needs to know. */
export interface MebelPick {
  furnitureId: string
  name: string
  category?: string | null
  /** Footprint, metres; 0 where the catalog does not know it. */
  sizeM: { w: number; d: number }
  heightM?: number
  /** The catalog's (or the upload's) own: read only now, when the piece is added. */
  placement: FurniturePlacement
  /** What it is, when its name does not say it (a piece made on /mebel). */
  role?: FurnitureRole
  madeBlobId?: string
  /** As big as it was made under any ceiling (a piece made on /mebel). */
  fixedSize?: boolean
  /** Where its bottom goes on a wall, mm, wherever the wall was tapped (a wall row made on /mebel). */
  bottomMm?: number
}

/** A model of unknown size is taken as this, metres (as nextFurnitureSpot). */
const UNKNOWN = { w: 0.6, d: 0.6, h: 0.8 }
/** A hung piece of unknown depth: a mirror or a shelf, not a cabinet, metres. */
const UNKNOWN_HUNG_D = 0.2

type State = ReturnType<typeof useRoomStore.getState>

/** A shop catalog row as a pick. */
export function catalogPick(f: CatalogFurniture): MebelPick {
  return {
    furnitureId: f.id, name: f.name_uz, category: f.category,
    sizeM: { w: (f.footprint_w ?? 0) / 100, d: (f.footprint_d ?? 0) / 100 },
    heightM: f.height_cm ? f.height_cm / 100 : undefined,
    // A row cached before the field existed has none: a floor piece, as the backend's default.
    placement: f.placement ?? 'pol',
  }
}

/** A user's own upload as a pick. */
export function uploadPick(e: UserFurnitureEntry): MebelPick {
  return {
    furnitureId: e.id, name: e.name, category: e.category,
    sizeM: { w: e.sizeM.w, d: e.sizeM.d }, heightM: e.sizeM.h > 0 ? e.sizeM.h : undefined,
    placement: e.placement ?? 'pol',
    ...(isMade(e) ? { role: madeRole(e), madeBlobId: e.blobId, fixedSize: true, ...(e.placement === 'devor' ? { bottomMm: MADE_WALL_BOTTOM_MM } : {}) } : {}),
  }
}

// A menu may still hold a pick after a refetch has emptied or replaced this version.
function available(pick: MebelPick, s: State): boolean {
  if (!pick.madeBlobId) return true
  const current = s.userFurniture.find(e => e.id === pick.furnitureId)
  if (current?.modelPath && current.blobId === pick.madeBlobId && !s.emptyMade.includes(current.id)) return true
  showToast({ variant: 'error', title: i18n.t('studio.mebel.made_unavailable') })
  return false
}

/** A floor piece the room has no place for even when empty, either way round: the user is told, and it is
 *  not added (phone QA 2026-12, K7: a 2.45 m bed in a 1.2 m room was put through the walls). */
function tooBigForRoom(pick: MebelPick, s: State): boolean {
  const known = pick.sizeM.w > 0 && pick.sizeM.d > 0
  if (!known || fitsInRoom(s.geometry, pick.sizeM)) return false
  showToast({
    variant: 'error',
    title: i18n.t('studio.furn.too_big_title', { name: pick.name }),
    description: i18n.t('studio.furn.too_big_desc', { w: pick.sizeM.w.toFixed(2), d: pick.sizeM.d.toFixed(2) }),
  })
  return true
}

/** Puts a piece where the floor was tapped (world metres): a wall piece on the nearest wall, the rest
 *  right there; moved to the nearest free place, else the usual menu rule. Returns its id, or null when
 *  the piece fits the room nowhere (`tooBigForRoom`). */
export function placeOnFloor(pick: MebelPick, pointM: { x: number; z: number }): string | null {
  // A ceiling piece picked off the floor hangs over the tapped spot.
  if (pick.placement === 'shift') return hangFromCeiling(pick, pointM)
  const s = useRoomStore.getState()
  if (!available(pick, s) || tooBigForRoom(pick, s)) return null
  const role = pick.role ?? placementRole(inferRole(pick.category, pick.name), pick.name)
  const kind = effectiveRoomType(s.roomType, s.name)
  const keepClear = kind === 'hammom' || kind === 'oshxona' ? riserKeepClear(s.geometry, roomRiser(s.geometry, s.plumbingRiser)) : []
  const size = pick.sizeM.w > 0 && pick.sizeM.d > 0 ? pick.sizeM : UNKNOWN
  const spot = floorSpotAtMm(placementGeometry(s), placedFurnitureBoxes(s), size, role, pointM, keepClear)
    ?? nextFurnitureSpot(pick)
  if (!spot) return null
  const id = nanoid()
  s.placeFurniture({ id, furniture_id: pick.furnitureId, ...spot })
  return id
}

/** What a hung piece keeps off besides the wall's own openings, sockets and rails: the kitchen sets and
 *  the other hung pieces (spec). A piece standing on the floor under it is not in the way. */
function blockingPieces(s: State) {
  return placedFurnitureBoxes(s)
    .filter((p) => p.hung || p.kitchenRow)
    .map((p) => hungSolid(p, { w: p.w, d: p.d, h: p.h ?? UNKNOWN.h }, (p.y0 ?? 0) * 1000))
}

/**
 * Hangs a piece on `wallId` where it was tapped (`point`, world metres: its height is the piece's
 * middle), or, from the corner menu, with no point: on the picked wall, else the first wall with room,
 * its middle 150 cm up; one with a height of its own (`bottomMm`) at that. Kept between the floor and the ceiling and clear of what is on the wall. When no
 * safe spot exists the user is told and nothing is placed.
 */
export function hangOnWall(pick: MebelPick, wallId: string | null, point: { x: number; y: number; z: number } | null, scaleOverride?: number): string | null {
  const s = useRoomStore.getState()
  if (!available(pick, s)) return null
  const geometry = placementGeometry(s)
  const walls = roomModel(geometry).walls
  const size = {
    w: pick.sizeM.w > 0 ? pick.sizeM.w : UNKNOWN.w,
    d: pick.sizeM.d > 0 ? pick.sizeM.d : UNKNOWN_HUNG_D,
    h: pick.heightM && pick.heightM > 0 ? pick.heightM : UNKNOWN.h,
  }
  const centreMm = pick.bottomMm !== undefined ? pick.bottomMm + size.h * 500 : point ? point.y * 1000 : HANG_CENTRE_MM
  const elevationMm = hangElevationMm(centreMm, size.h * 1000, s.ceilingHeight)
  const others = blockingPieces(s)
  const obstacles = (id: string) => wallObstacleSolids(geometry, id, { electrical: s.electricals, rails: s.towelRails, others })
  const asked = wallId && walls.some((w) => w.id === wallId) ? wallId : null
  const wantAlong = (id: string) => (point ? alongOnWallMm(s.geometry, id, point) : null)
    ?? (walls.find((w) => w.id === id)!.length * 1000) / 2
  // The tapped or picked wall only; from the corner with none picked, every wall in turn.
  const tryWalls = asked ? [asked] : walls.map((w) => w.id)
  let chosen: { wallId: string; alongMm: number } | null = null
  for (const id of tryWalls) {
    const along = freeHangAlongMm(geometry, id, wantAlong(id), size, elevationMm, obstacles(id))
    if (along !== null) { chosen = { wallId: id, alongMm: along }; break }
  }
  if (!chosen) {
    const id = asked ?? walls[0]?.id
    if (!id) return null
    if (geometry.walls.find(w => w.id === id)?.elements?.some(isSharedDoor)) {
      showToast({ variant: 'warning', title: i18n.t('studio.furn.shared_door_blocked', { name: pick.name }) })
      return null
    }
    showToast({ variant: 'warning', title: i18n.t('studio.furn.no_wall_title', { name: pick.name }), description: i18n.t('studio.furn.no_hang_desc') })
    return null
  }
  const pose = hungPose(s.geometry, chosen.wallId, chosen.alongMm, size)!
  const id = nanoid()
  s.placeFurniture({ id, furniture_id: pick.furnitureId, x: pose.x, y: pose.y, rotation: pose.rotation, wallId: chosen.wallId, elevationMm, ...scaled(scaleOverride) })
  return id
}

/**
 * Hangs a ceiling piece (a chandelier, a pendant) from the ceiling: over `pointM` (world metres) where
 * the ceiling or the floor was tapped, or, from a menu with no point, in the middle of the room; clear of
 * the other ceiling pieces (lib/furnitureMount ceilingSpotAtMm). Its top is drawn at the ceiling by the
 * size the model is drawn at (`onCeiling`), so it needs no height of its own. Returns its id.
 */
export function hangFromCeiling(pick: MebelPick, pointM: { x: number; z: number } | null, scaleOverride?: number): string | null {
  const s = useRoomStore.getState()
  if (!available(pick, s)) return null
  const onCeiling = new Set(shownFurniture(s).filter((f) => f.onCeiling).map((f) => f.id))
  const others = placedFurnitureBoxes(s).filter((p) => onCeiling.has(p.id!))
  const spot = ceilingSpotAtMm(s.geometry, others, pick.sizeM, pointM)
  const id = nanoid()
  s.placeFurniture({ id, furniture_id: pick.furnitureId, ...spot, onCeiling: true, ...scaled(scaleOverride) })
  return id
}

/** The corner menu's add (and the Mebel panel's, and the add sheet's): a wall piece hung on the picked
 *  wall (or the first with room), a ceiling piece from the middle of the ceiling, the rest where the menu
 *  has always put them. `scaleOverride` is the size the user picked (the add sheet): `pick.sizeM` and
 *  `heightM` are to be that size already. */
export function addFromCorner(pick: MebelPick, selectedWall: string | null, scaleOverride?: number): string | null {
  if (pick.placement === 'devor') return hangOnWall(pick, selectedWall, null, scaleOverride)
  if (pick.placement === 'shift') return hangFromCeiling(pick, null, scaleOverride)
  if (!available(pick, useRoomStore.getState()) || tooBigForRoom(pick, useRoomStore.getState())) return null
  const spot = nextFurnitureSpot(pick)
  if (!spot) return null
  const id = nanoid()
  useRoomStore.getState().placeFurniture({
    id, furniture_id: pick.furnitureId,
    ...spot,
    ...scaled(scaleOverride),
  })
  return id
}

/** A picked size other than the model's own, as a placed piece's field. */
function scaled(scaleOverride: number | undefined): { scaleOverride?: number } {
  return scaleOverride !== undefined && scaleOverride !== 1 ? { scaleOverride } : {}
}
