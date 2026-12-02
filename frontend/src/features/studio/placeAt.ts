/**
 * Adding a piece where the user pointed (spec 2026-12-02, mebel pol va devor halqasida): on the floor
 * where it was tapped, on the wall where it was tapped, or — from the corner menu — a wall piece on the
 * picked wall. The geometry is lib/furnitureMount's; this reads the open room from the store.
 */
import i18n from '@/i18n'
import { nanoid } from 'nanoid'
import { useRoomStore } from '@/store/roomStore'
import type { FurniturePlacement } from '@/lib/furnitureCatalog'
import { inferRole, isKitchenSet } from '@/lib/furnitureRole'
import { roomModel } from '@/lib/aiDesignLayout'
import {
  HANG_CENTRE_MM, alongOnWallMm, floorSpotAtMm, freeHangAlongMm, hangElevationMm, hungPose, hungSolid, wallObstacleSolids,
} from '@/lib/furnitureMount'
import { roomRiser } from '@/lib/plumbingRuns'
import { riserKeepClear } from '@/lib/bathroomBoxes'
import { effectiveRoomType } from '@/lib/roomType'
import { showToast } from '@/components/ui/Toast'
import { nextFurnitureSpot, placedFurnitureBoxes } from './nextFurnitureSpot'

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
}

/** A model of unknown size is taken as this, metres (as nextFurnitureSpot). */
const UNKNOWN = { w: 0.6, d: 0.6, h: 0.8 }
/** A hung piece of unknown depth: a mirror or a shelf, not a cabinet, metres. */
const UNKNOWN_HUNG_D = 0.2

type State = ReturnType<typeof useRoomStore.getState>

/** Puts a piece where the floor was tapped (world metres): a wall piece on the nearest wall, the rest
 *  right there; moved to the nearest free place, else the usual menu rule. Returns its id. */
export function placeOnFloor(pick: MebelPick, pointM: { x: number; z: number }): string {
  const s = useRoomStore.getState()
  const role = inferRole(pick.category, pick.name)
  const kind = effectiveRoomType(s.roomType, s.name)
  const keepClear = kind === 'hammom' || kind === 'oshxona' ? riserKeepClear(s.geometry, roomRiser(s.geometry, s.plumbingRiser)) : []
  const size = pick.sizeM.w > 0 && pick.sizeM.d > 0 ? pick.sizeM : UNKNOWN
  const spot = floorSpotAtMm(s.geometry, placedFurnitureBoxes(s), size, role, pointM, keepClear)
    ?? nextFurnitureSpot({ name: pick.name, category: pick.category, sizeM: pick.sizeM, heightM: pick.heightM })
  const id = nanoid()
  s.placeFurniture({ id, furniture_id: pick.furnitureId, ...spot })
  return id
}

/** What a hung piece keeps off besides the wall's own openings, sockets and rails: the kitchen sets and
 *  the other hung pieces (spec). A piece standing on the floor under it is not in the way. */
function blockingPieces(s: State) {
  return placedFurnitureBoxes(s)
    .filter((p) => p.hung || p.role === 'kitchen_set' || isKitchenSet(p.name))
    .map((p) => hungSolid(p, { w: p.w, d: p.d, h: p.h ?? UNKNOWN.h }, (p.y0 ?? 0) * 1000))
}

/**
 * Hangs a piece on `wallId` where it was tapped (`point`, world metres: its height is the piece's
 * middle), or, from the corner menu, with no point: on the picked wall, else the first wall with room,
 * its middle 150 cm up. Kept between the floor and the ceiling and clear of what is on the wall. With no
 * free place it still hangs where it was asked and the user is told. Returns its id, or null when the
 * room has no walls.
 */
export function hangOnWall(pick: MebelPick, wallId: string | null, point: { x: number; y: number; z: number } | null): string | null {
  const s = useRoomStore.getState()
  const walls = roomModel(s.geometry).walls
  const size = {
    w: pick.sizeM.w > 0 ? pick.sizeM.w : UNKNOWN.w,
    d: pick.sizeM.d > 0 ? pick.sizeM.d : UNKNOWN_HUNG_D,
    h: pick.heightM && pick.heightM > 0 ? pick.heightM : UNKNOWN.h,
  }
  const elevationMm = hangElevationMm(point ? point.y * 1000 : HANG_CENTRE_MM, size.h * 1000, s.ceilingHeight)
  const others = blockingPieces(s)
  const obstacles = (id: string) => wallObstacleSolids(s.geometry, id, { electrical: s.electricals, rails: s.towelRails, others })
  const asked = wallId && walls.some((w) => w.id === wallId) ? wallId : null
  const wantAlong = (id: string) => (point ? alongOnWallMm(s.geometry, id, point) : null)
    ?? (walls.find((w) => w.id === id)!.length * 1000) / 2
  // The tapped or picked wall only; from the corner with none picked, every wall in turn.
  const tryWalls = asked ? [asked] : walls.map((w) => w.id)
  let chosen: { wallId: string; alongMm: number } | null = null
  for (const id of tryWalls) {
    const along = freeHangAlongMm(s.geometry, id, wantAlong(id), size, elevationMm, obstacles(id))
    if (along !== null) { chosen = { wallId: id, alongMm: along }; break }
  }
  if (!chosen) {
    const id = asked ?? walls[0]?.id
    if (!id) return null
    chosen = { wallId: id, alongMm: wantAlong(id) }
    showToast({ variant: 'warning', title: i18n.t('studio.furn.no_wall_title', { name: pick.name }), description: i18n.t('studio.furn.no_hang_desc') })
  }
  const pose = hungPose(s.geometry, chosen.wallId, chosen.alongMm, size)!
  const id = nanoid()
  s.placeFurniture({ id, furniture_id: pick.furnitureId, x: pose.x, y: pose.y, rotation: pose.rotation, wallId: chosen.wallId, elevationMm })
  return id
}

/** The corner menu's add: a wall piece hung on the picked wall (or the first with room), the rest where
 *  the menu has always put them. */
export function addFromCorner(pick: MebelPick, selectedWall: string | null): string | null {
  if (pick.placement === 'devor') return hangOnWall(pick, selectedWall, null)
  const id = nanoid()
  useRoomStore.getState().placeFurniture({
    id, furniture_id: pick.furnitureId,
    ...nextFurnitureSpot({ name: pick.name, category: pick.category, sizeM: pick.sizeM, heightM: pick.heightM }),
  })
  return id
}
