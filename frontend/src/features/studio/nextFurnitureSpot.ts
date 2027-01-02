import { isHidden } from '@/lib/ownedItems'
import i18n from '@/i18n'
import { useRoomStore, type WallElement } from '@/store/roomStore'
import { FURNITURE_CATALOG } from '@/lib/furnitureCatalog'
import { resolveCatalogEntry } from '@/lib/furnitureEntry'
import { inferRole, isKitchenSet, placementRole, type FurnitureRole } from '@/lib/furnitureRole'
import { holdsKitchenSink, madeRole } from '@/lib/madePiece'
import { shownFurniture } from '@/lib/shownFurniture'
import { isMade } from '@/lib/userShelf'
import { ceilingFitSize } from '@/lib/modelSize'
import { freeFurnitureSpotMm, type PlacedBox } from '@/lib/placement'
import { roomRiser, wallWalk } from '@/lib/plumbingRuns'
import { railSize } from '@/lib/towelRail'
import { washerBox } from '@/lib/washer'
import { blocksOpening, roomModel, type Rect } from '@/lib/aiDesignLayout'
import type { Room } from '@/lib/api'
import { queryClient } from '@/lib/queryClient'
import { withFlatOpenings } from '@/lib/layoutOpenings'
import { riserKeepClear } from '@/lib/bathroomBoxes'
import { effectiveRoomType } from '@/lib/roomType'
import { showToast } from '@/components/ui/Toast'
import { floorSpotAtMm, ceilingElevationMm, isHung, isOnCeiling } from '@/lib/furnitureMount'

export function isSharedDoor(e: WallElement) {
  return e.type !== 'deraza' && !!(e.borrowedFrom || e.sharedPartition)
}

// Read the same neighbours as useFlatRooms at click time. Never persist a
// borrowed door in the active room or charge for it twice in the estimate.
export function placementGeometry(s: ReturnType<typeof useRoomStore.getState>) {
  if (!s.roomId || !s.apartmentId) return s.geometry
  const rooms = queryClient.getQueryData<Room[]>(['apt-rooms', s.apartmentId])
  return rooms ? withFlatOpenings(s.geometry, s.roomId, rooms, s.layoutPos) : s.geometry
}

/** A model of unknown size is taken as this, metres. */
const UNKNOWN = { w: 0.6, d: 0.6, h: 0.8 }
/** A shower's height when its shop row gives none, metres. */
const SHOWER_H = 2.0

/**
 * The pieces standing in the open room, as boxes (mm centres, metre sizes, as drawn: a model taller
 * than the ceiling drawn smaller). Shared by every "add" that must keep clear of them.
 */
export function placedFurnitureBoxes(s: ReturnType<typeof useRoomStore.getState> = useRoomStore.getState()): PlacedBox[] {
  const sizeOf = (id: string) => {
    const row = s.catalogFurniture.find((c) => c.id === id)
    const size = s.userFurniture.find((e) => e.id === id)?.sizeM
      ?? resolveCatalogEntry(row)?.sizeM
      ?? FURNITURE_CATALOG.find((e) => e.id === id)?.sizeM
    if (!size) return undefined
    const fit = ceilingFitSize(size, row?.height_cm ? row.height_cm / 100 : undefined, s.ceilingHeight)
    // Drawn smaller to fit under the ceiling: its height by the same factor.
    // A shop row with no height reads as 0 m tall (mobile QA 2026-11-18, #298: a toilet then touched no
    // machine at any height): an unknown height is the usual one, not none.
    const raw = row?.height_cm ? row.height_cm / 100 : (size as { h?: number }).h
    // A glass shower is a room's height, not a cabinet's (mobile QA #381): read as 0.8 m, the towel rails hidden
    // inside one at 1 m touched nothing, and the panel never said so.
    const h = raw && raw > 0 ? raw : roleOf(id) === 'shower' ? SHOWER_H : UNKNOWN.h
    return { ...fit, h: h * (size.w > 0 ? fit.w / size.w : 1) }
  }
  const nameOf = (f: { furniture_id: string; name?: string }) =>
    s.userFurniture.find((e) => e.id === f.furniture_id)?.name
    ?? FURNITURE_CATALOG.find((e) => e.id === f.furniture_id)?.name
    ?? f.name ?? s.catalogFurniture.find((c) => c.id === f.furniture_id)?.name_uz
  const roleOf = (id: string) => {
    const row = s.catalogFurniture.find((c) => c.id === id)
    if (row) return inferRole(row.category, row.name_uz)
    const own = s.userFurniture.find((e) => e.id === id)
    if (own && isMade(own)) return madeRole(own)
    const name = own?.name ?? FURNITURE_CATALOG.find((e) => e.id === id)?.name
    return name ? inferRole(null, name) : undefined
  }
  return shownFurniture(s).filter((f) => !isHidden(f)).map((f) => {
    const size = sizeOf(f.furniture_id) ?? UNKNOWN
    const k = f.scaleOverride ?? 1
    const w = f.lengthCm && f.lengthCm > 0 ? f.lengthCm / 100 : size.w * k
    const h = size.h * k
    // Off the floor: on a wall at its height, or from the ceiling with its top at the ceiling.
    const y0 = isOnCeiling(f) ? ceilingElevationMm(h * 1000, s.ceilingHeight) / 1000 : isHung(f) || f.tabletop ? (f.elevationMm ?? 0) / 1000 : null
    const name = nameOf(f), role = roleOf(f.furniture_id)
    const own = s.userFurniture.find((e) => e.id === f.furniture_id)
    const made = isMade(own)
    return {
      x: f.x, y: f.y, rotation: f.rotation, w, d: size.d * k, h, id: f.id, name, role,
      kitchenRow: made ? holdsKitchenSink(own!) : role === 'kitchen_set' || isKitchenSet(name),
      ...(made ? { made } : {}),
      ...(y0 !== null ? { hung: true, y0 } : {}),
    }
  })
}

/** How far a rail's floor strip reaches from its wall, and how far past its sides it keeps clear, metres. */
const RAIL_STRIP_D = 0.1
const RAIL_SIDE_GAP = 0.05

/**
 * The floor under the towel rails and the machines on the walls (phone QA #392, other 1): a shower or bath
 * added from a menu keeps off them, as a rail keeps off a shower (QA #381). A rail is a strip along its wall.
 */
function wallFixtureFloor(s: ReturnType<typeof useRoomStore.getState>): Rect[] {
  const walk = wallWalk(s.geometry)
  const rails = (s.towelRails ?? []).flatMap((r): Rect[] => {
    const w = walk.find((x) => x.id === r.wallId)
    if (!w) return []
    const t = r.positionMm / 1000
    return [{
      x: w.startX + w.dirX * t + w.nx * RAIL_STRIP_D / 2, z: w.startZ + w.dirZ * t + w.nz * RAIL_STRIP_D / 2,
      w: railSize(r).w / 1000 + 2 * RAIL_SIDE_GAP, d: RAIL_STRIP_D, rotation: Math.atan2(w.nx, w.nz),
    }]
  })
  const machines = (s.washers ?? []).flatMap((m) => washerBox(s.geometry, m) ?? [])
  return [...rails, ...machines]
}

/**
 * Where a piece added from a menu goes in the open room, and which way it faces: clear of what is
 * already there, against a wall when it belongs on one (`freeFurnitureSpotMm`). Every "add" surface
 * calls this, so none of them drops a piece on top of another again (QA 2026-11-05 #5).
 *
 * Sizes are the ones the studio draws: a model taller than the ceiling is drawn smaller
 * (`ceilingFitSize`), so `heightM`, when the catalog knows it, is passed in for that.
 *
 * A piece that belongs on a wall but fits on none is still added, and the user is told (QA re-check
 * R1): it stands in the middle, where they would otherwise find it with no word why.
 */
export function nextFurnitureSpot(item: {
  name: string; category?: string | null; sizeM?: { w: number; d: number }; heightM?: number
  /** What it is, when its name does not say it, and whether no ceiling makes it smaller (a piece made on /mebel). */
  role?: FurnitureRole; fixedSize?: boolean
}): {
  x: number; y: number; rotation: number; lengthCm?: number
} | null {
  const s = useRoomStore.getState()
  const placed = placedFurnitureBoxes(s)
  const known = item.sizeM && item.sizeM.w > 0 && item.sizeM.d > 0 ? item.sizeM : null
  const size = !known ? UNKNOWN : item.fixedSize ? known : ceilingFitSize(known, item.heightM, s.ceilingHeight)
  const riser = roomRiser(s.geometry, s.plumbingRiser)
  // A bathroom or kitchen has the riser boxed in with a revision hatch (BathroomBoxes3D): nothing
  // auto-placed stands on the box or in front of the hatch (QA 2026-11-18 #7).
  const kind = effectiveRoomType(s.roomType, s.name)
  const role = item.role ?? placementRole(inferRole(item.category, item.name), item.name)
  const keepClear = [
    ...(kind === 'hammom' || kind === 'oshxona' ? riserKeepClear(s.geometry, riser) : []),
    ...(role === 'shower' || role === 'bathtub' ? wallFixtureFloor(s) : []),
  ]
  // The walls with plumbing: the points saved by hand or by a fixture, and the walls a kitchen sink or a
  // machine stands on (their points are worked out, not saved: kitchen re-check 2026-11-19 R1).
  const plumbingWalls = [...new Set([...(s.plumbing ?? []).map((p) => p.wallId), ...(s.washers ?? []).map((m) => m.wallId)])]
  const geometry = placementGeometry(s)
  const { onWall, lengthM, inSwing, ...spot } = freeFurnitureSpotMm(geometry, placed, size, role, riser, keepClear, { plumbingWalls })
  // The legacy last resort can drop an item into a door swing, even
  // without setting inSwing (e.g. the centre fallback). A shared passage
  // must remain usable from both sides, including the owning room.
  if (role !== 'rug' && geometry.walls.some(w => w.elements?.some(isSharedDoor))) {
    const footprint = { w: lengthM ?? size.w, d: size.d }
    const rect = { ...footprint, x: spot.x / 1000, z: spot.y / 1000, rotation: spot.rotation }
    if (blocksOpening(rect, false, roomModel(geometry), { doors: true, windows: false })) {
      const alternative = floorSpotAtMm(geometry, placed, footprint, role, rect, keepClear)
      if (alternative) return lengthM === undefined ? alternative : { ...alternative, lengthCm: Math.round(lengthM * 100) }
      showToast({ variant: 'warning', title: i18n.t('studio.furn.shared_door_blocked', { name: item.name }) })
      return null
    }
  }
  if (inSwing) {
    // Only a door's swing had room for it (phone QA 2026-12, K7): put there, and the user told why.
    showToast({
      variant: 'warning',
      title: i18n.t('studio.furn.in_swing_title', { name: item.name }),
      description: i18n.t('studio.furn.in_swing_desc'),
    })
  }
  if (onWall === false) {
    showToast({
      variant: 'warning',
      title: i18n.t('studio.furn.no_wall_title', { name: item.name }),
      description: i18n.t('studio.furn.no_wall_desc'),
    })
  }
  if (lengthM !== undefined) {
    // A kitchen set is made to measure: cut to the wall it stands on, and the user told so.
    showToast({
      variant: 'default',
      title: i18n.t('studio.furn.cut_to_wall_title', { name: item.name }),
      description: i18n.t('studio.furn.cut_to_wall_desc', { length: (lengthM).toFixed(2), full: size.w.toFixed(2) }),
    })
    return { ...spot, lengthCm: Math.round(lengthM * 100) }
  }
  return spot
}
