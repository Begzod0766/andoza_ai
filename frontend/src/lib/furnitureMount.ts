/**
 * Furniture on a wall and furniture put where the floor was tapped (spec 2026-12-02, mebel pol va devor
 * halqasida). Pure geometry: store millimetres for a piece's centre (room-centred), world metres for
 * the walls (lib/aiDesignLayout roomModel, the frame openings and sockets are measured in).
 *
 * A hung piece is a PlacedFurniture with `wallId` and `elevationMm` (its bottom edge above the floor).
 * Those two say it is hung, not the catalog's `placement`: that is read only when the piece is added,
 * so a piece put on the floor before this existed stays where it is.
 *
 * A piece hung from the ceiling (a chandelier, a pendant: the catalog's `placement = 'shift'`) is one
 * with `onCeiling`: its top is drawn at the ceiling, whatever size the model is drawn at, and it stands
 * where it was put on the plan. Like a hung piece it takes no floor.
 */
import type { PlacedElectrical, PlacedFurniture, RoomGeometry, TowelRail } from '@/store/types'
import type { FurnitureRole } from '@/lib/furnitureRole'
import type { PlacedBox } from '@/lib/placement'
import { blocksOpening, overlaps, roomModel, WALL_GAP, type Rect, type RoomModel } from '@/lib/aiDesignLayout'
import { clashingPieces, railSolid, type Solid } from '@/lib/wallItemClash'
import { ELECTRICAL_DIMS } from '@/pages/studio/three-d/constants'

/** Where the middle of a piece hung from the corner menu goes, mm above the floor (spec). */
export const HANG_CENTRE_MM = 1500
/** The step a hung piece is slid along its wall to find a free place, mm. */
const HANG_STEP_MM = 50
/** How far into the room a door or window is taken to reach, for a hung piece's clash, metres. */
const OPENING_DEPTH_M = 0.3
/** A socket's or switch's depth off the wall, metres. */
const DEVICE_DEPTH_M = 0.05

/** The pieces that stand with their back on a wall: they go to the wall nearest the tap. */
const WALL_ROLES = new Set<FurnitureRole>(['sofa', 'bed', 'wardrobe', 'shelf', 'tv_unit', 'desk', 'nightstand'])
const TALL_ROLES = new Set<FurnitureRole>(['wardrobe', 'shelf', 'tv_unit'])

export function isHung(f: Pick<PlacedFurniture, 'wallId' | 'elevationMm'>): boolean {
  return typeof f.wallId === 'string' && typeof f.elevationMm === 'number'
}

/** Hung from the ceiling: its top at the ceiling, where it was put on the plan. */
export function isOnCeiling(f: Pick<PlacedFurniture, 'onCeiling'>): boolean {
  return f.onCeiling === true
}

/** Off the floor, on a wall or from the ceiling: it takes no floor, so a piece goes under it. */
export function isOffFloor(f: Pick<PlacedFurniture, 'wallId' | 'elevationMm' | 'onCeiling'>): boolean {
  return isHung(f) || isOnCeiling(f)
}

/** The bottom edge, mm, of a piece `heightMm` tall hung from a ceiling `ceilingMm` high: its top touches
 *  the ceiling; on the floor when it is taller than the room. */
export function ceilingElevationMm(heightMm: number, ceilingMm: number): number {
  return Math.round(Math.max(0, ceilingMm - heightMm))
}

/** The bottom edge, mm, for a piece `heightMm` tall whose middle is wanted at `centreMm`: kept between
 *  the floor and the ceiling, and on the floor when it is taller than the room. */
export function hangElevationMm(centreMm: number, heightMm: number, ceilingMm: number): number {
  const top = Math.max(0, ceilingMm - heightMm)
  return Math.round(Math.max(0, Math.min(top, centreMm - heightMm / 2)))
}

type Wall = RoomModel['walls'][number]

function wallOf(geometry: RoomGeometry, wallId: string): Wall | undefined {
  return roomModel(geometry).walls.find((w) => w.id === wallId)
}

/** World point (metres) `alongM` from the wall's position-0 end, `outM` into the room. */
function onWall(w: Wall, alongM: number, outM: number) {
  const t = alongM - w.length / 2
  return { x: w.midX + w.dirX * t + w.nx * outM, z: w.midZ + w.dirZ * t + w.nz * outM }
}

/** A piece hung on `wallId` centred `alongMm` along it (kept on the wall), back on the wall, facing
 *  the room: its store centre and turn. Null for a wall the room does not have. */
export function hungPose(
  geometry: RoomGeometry, wallId: string, alongMm: number, size: { w: number; d: number },
): { x: number; y: number; rotation: number; alongMm: number } | null {
  const w = wallOf(geometry, wallId)
  if (!w) return null
  const L = w.length * 1000
  const half = (size.w * 1000) / 2
  const along = half * 2 >= L ? L / 2 : Math.min(L - half, Math.max(half, alongMm))
  const p = onWall(w, along / 1000, size.d / 2)
  return { x: Math.round(p.x * 1000), y: Math.round(p.z * 1000), rotation: Math.atan2(w.nx, w.nz), alongMm: Math.round(along) }
}

/** The wall nearest a world point (metres) and how far along it the point falls, mm. */
export function nearestWallAlong(
  geometry: RoomGeometry, p: { x: number; z: number },
): { wallId: string; alongMm: number; distM: number } | null {
  let best: { wallId: string; alongMm: number; distM: number } | null = null
  for (const w of roomModel(geometry).walls) {
    const along = (p.x - w.midX) * w.dirX + (p.z - w.midZ) * w.dirZ + w.length / 2
    const t = Math.min(w.length, Math.max(0, along))
    const q = onWall(w, t, 0)
    const dist = Math.hypot(p.x - q.x, p.z - q.z)
    if (!best || dist < best.distM) best = { wallId: w.id, alongMm: Math.round(t * 1000), distM: dist }
  }
  return best
}

/** A piece as a solid (world metres) for the 3D clash check. */
export function hungSolid(pose: { x: number; y: number; rotation: number }, size: { w: number; d: number; h: number }, elevationMm: number): Solid {
  return {
    rect: { x: pose.x / 1000, z: pose.y / 1000, w: size.w, d: size.d, rotation: pose.rotation },
    y0: elevationMm / 1000,
    y1: elevationMm / 1000 + size.h,
  }
}

/** A strip on the wall's face, `fromM`..`toM` along it, `depthM` deep, as a solid. */
function wallStrip(w: Wall, fromM: number, toM: number, depthM: number, y0: number, y1: number): Solid {
  const c = onWall(w, (fromM + toM) / 2, depthM / 2)
  return { rect: { x: c.x, z: c.z, w: toM - fromM, d: depthM, rotation: Math.atan2(w.nx, w.nz) }, y0, y1 }
}

/** What a hung piece on `wallId` must keep off (spec): its doors and windows, the sockets and switches on
 *  it, the towel rails, and `others` (kitchen sets, other hung pieces) as the caller gives them. */
export function wallObstacleSolids(
  geometry: RoomGeometry, wallId: string,
  items: { electrical?: readonly PlacedElectrical[]; rails?: readonly TowelRail[]; others?: readonly Solid[] },
): Solid[] {
  const w = wallOf(geometry, wallId)
  if (!w) return [...(items.others ?? [])]
  const openings = (geometry.walls.find((x) => x.id === wallId)?.elements ?? []).map((e) => wallStrip(
    w, e.position / 1000, (e.position + e.width) / 1000, OPENING_DEPTH_M,
    e.type === 'deraza' ? e.sill_height / 1000 : 0, ((e.type === 'deraza' ? e.sill_height : 0) + e.height) / 1000,
  ))
  const devices = (items.electrical ?? []).filter((d) => d.wallId === wallId).map((d) => {
    const dims = ELECTRICAL_DIMS[d.type] ?? { w: 0.1, h: 0.1 }
    const at = d.positionMm / 1000
    return wallStrip(w, at - dims.w / 2, at + dims.w / 2, DEVICE_DEPTH_M, d.heightMm / 1000, d.heightMm / 1000 + dims.h)
  })
  const rails = (items.rails ?? []).filter((r) => r.wallId === wallId).flatMap((r) => railSolid(geometry, r) ?? [])
  return [...openings, ...devices, ...rails, ...(items.others ?? [])]
}

/**
 * The place along `wallId` nearest `alongMm` where the piece hangs clear of `obstacles` (a 3D check:
 * footprints and heights both meet), searched in 5 cm steps both ways. Null when the wall has none.
 */
export function freeHangAlongMm(
  geometry: RoomGeometry, wallId: string, alongMm: number,
  size: { w: number; d: number; h: number }, elevationMm: number, obstacles: readonly Solid[],
): number | null {
  const w = wallOf(geometry, wallId)
  if (!w) return null
  const L = w.length * 1000
  if (size.w * 1000 > L + 0.001) return null
  const openings = geometry.walls.find(x => x.id === wallId)?.elements ?? []
  const half = size.w * 500 + 50 // include the trim outside the opening
  const pieces = obstacles.map((o, i) => ({ ...o, id: String(i), name: '' }))
  const start = hungPose(geometry, wallId, alongMm, size)!.alongMm
  for (let k = 0; k * HANG_STEP_MM <= L; k++) {
    for (const sign of k === 0 ? [1] : [1, -1]) {
      const want = start + sign * k * HANG_STEP_MM
      if (want < 0 || want > L) continue
      const pose = hungPose(geometry, wallId, want, size)!
      if (pose.alongMm !== Math.round(want) && k > 0) continue
      if (openings.some(e => {
        const sill = e.type === 'deraza' ? e.sill_height : 0
        return elevationMm < sill + e.height && elevationMm + size.h * 1000 > sill &&
          pose.alongMm + half > e.position && pose.alongMm - half < e.position + e.width
      })) continue
      if (clashingPieces(hungSolid(pose, size, elevationMm), pieces).length === 0) return pose.alongMm
    }
  }
  return null
}

/** How far along `wallId` a world point (metres) falls, mm from its position-0 end; null for a wall
 *  the room does not have. */
export function alongOnWallMm(geometry: RoomGeometry, wallId: string, p: { x: number; z: number }): number | null {
  const w = wallOf(geometry, wallId)
  return w ? Math.round(((p.x - w.midX) * w.dirX + (p.z - w.midZ) * w.dirZ + w.length / 2) * 1000) : null
}

/**
 * Where a hung piece is drawn, by the size it is actually drawn at (phone QA 2026-12-02). It was hung by
 * its catalog or upload size, and a model can be drawn bigger than that (a mis-scaled upload is brought to
 * the ceiling's height): drawn at the saved centre it went half through the wall and through the ceiling.
 * So its back goes on the wall by its drawn depth, it stays inside the wall's ends by its drawn width, and
 * its top under the ceiling. A piece drawn as its catalog says is drawn exactly where it was saved. Null
 * for a wall the room no longer has: the caller draws it where it was saved.
 */
export function hungDrawnPose(
  geometry: RoomGeometry, item: Pick<PlacedFurniture, 'x' | 'y' | 'wallId' | 'elevationMm'>,
  drawn: { w: number; d: number; h: number }, ceilingMm: number,
): { x: number; y: number; rotation: number; elevationMm: number } | null {
  if (!item.wallId) return null
  const along = alongOnWallMm(geometry, item.wallId, { x: item.x / 1000, z: item.y / 1000 })
  if (along === null) return null
  const pose = hungPose(geometry, item.wallId, along, drawn)!
  const top = Math.max(0, ceilingMm - drawn.h * 1000)
  return { x: pose.x, y: pose.y, rotation: pose.rotation, elevationMm: Math.round(Math.max(0, Math.min(top, item.elevationMm ?? 0))) }
}

/** Where a hung piece goes while dragged: the finger's point on its wall plane (world metres) gives the
 *  place along the wall and the height of its middle. Null for a wall the room does not have. */
export function hungDragPose(
  geometry: RoomGeometry, wallId: string, hit: { x: number; y: number; z: number },
  size: { w: number; d: number; h: number }, ceilingMm: number,
): { x: number; y: number; rotation: number; elevationMm: number } | null {
  const along = alongOnWallMm(geometry, wallId, hit)
  if (along === null) return null
  const pose = hungPose(geometry, wallId, along, size)!
  return { x: pose.x, y: pose.y, rotation: pose.rotation, elevationMm: hangElevationMm(hit.y * 1000, size.h * 1000, ceilingMm) }
}

/** The wall plane a hung piece is dragged on: a point on it and its normal (world metres). */
export function wallPlane(geometry: RoomGeometry, wallId: string): { x: number; z: number; nx: number; nz: number } | null {
  const w = wallOf(geometry, wallId)
  return w ? { x: w.midX, z: w.midZ, nx: w.nx, nz: w.nz } : null
}

/**
 * Whether a floor piece of `sizeM` (metres) fits inside the room at all, either way round, squared to
 * any of its walls. A 2.45 m bed in a 1.2 m room fits nowhere: it used to be put in the middle through
 * the walls, after a "no room at the wall" warning (phone QA 2026-12, K7). Searched on a 5 cm grid.
 */
export function fitsInRoom(geometry: RoomGeometry, sizeM: { w: number; d: number }): boolean {
  const model = roomModel(geometry)
  if (!model.walls.length) return true
  const ends = model.walls.flatMap((w) => [-1, 1].map((k) => ({ x: w.midX + w.dirX * k * w.length / 2, z: w.midZ + w.dirZ * k * w.length / 2 })))
  const minX = Math.min(...ends.map((p) => p.x)), maxX = Math.max(...ends.map((p) => p.x))
  const minZ = Math.min(...ends.map((p) => p.z)), maxZ = Math.max(...ends.map((p) => p.z))
  const turns = [...new Set(model.walls.map((w) => Math.round(Math.atan2(w.nx, w.nz) * 1e6) / 1e6))]
  const STEP = 0.05
  for (const rotation of turns) {
    for (let x = minX; x <= maxX + 1e-9; x += STEP) {
      for (let z = minZ; z <= maxZ + 1e-9; z += STEP) {
        if (model.inside({ x, z, w: sizeM.w, d: sizeM.d, rotation })) return true
      }
    }
  }
  return false
}

/**
 * Where a piece hung from the ceiling goes (store mm centre and turn): right where the ceiling or floor was
 * tapped, `pointM` (world metres), or with none — from a menu — in the middle of the room; moved to the
 * nearest place inside the room clear of the other ceiling pieces (`ceilingPieces`), in rings 10 cm apart.
 * Squared to the nearest wall, as a floor piece on the tap is. What stands on the floor is not in its way.
 * With no free place it goes where it was asked.
 */
export function ceilingSpotAtMm(
  geometry: RoomGeometry, ceilingPieces: readonly PlacedBox[], sizeM: { w: number; d: number },
  pointM: { x: number; z: number } | null,
): { x: number; y: number; rotation: number } {
  const model = roomModel(geometry)
  const size = { w: sizeM.w > 0 ? sizeM.w : 0.6, d: sizeM.d > 0 ? sizeM.d : 0.6 }
  const at = pointM ?? { x: (model.box.minX + model.box.maxX) / 2, z: (model.box.minZ + model.box.maxZ) / 2 }
  const near = nearestWallAlong(geometry, at)
  const wall = near ? model.walls.find((w) => w.id === near.wallId) : undefined
  const turn = wall ? Math.atan2(wall.nx, wall.nz) : 0
  const taken: Rect[] = ceilingPieces.map((p) => ({ x: p.x / 1000, z: p.y / 1000, w: p.w, d: p.d, rotation: p.rotation }))
  const mm = (r: { x: number; z: number }) => ({ x: Math.round(r.x * 1000), y: Math.round(r.z * 1000), rotation: turn })
  for (let ring = 0; ring <= 30; ring++) {
    const n = ring === 0 ? 1 : 8 * ring
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI
      const r = { x: at.x + Math.cos(a) * ring * 0.1, z: at.z + Math.sin(a) * ring * 0.1, w: size.w, d: size.d, rotation: turn }
      if (model.walls.length && !model.inside(r)) continue
      if (!taken.some((t) => overlaps(r, t, 0))) return mm(r)
    }
  }
  return mm(at)
}

/**
 * Where a piece goes when the floor was tapped at `pointM` (world metres), as the owner chose (A, mixed):
 *   - a piece that stands with its back on a wall: on the wall nearest the tap, where along it the tap was;
 *   - anything else: right on the tap, squared to the nearest wall.
 * Taken floor, a door's swing or the outside of the room move it to the nearest free place. Null when
 * there is none, and for a kitchen set, which keeps its own rule (its water wall and length): the caller
 * then falls back to `freeFurnitureSpotMm`.
 */
export function floorSpotAtMm(
  geometry: RoomGeometry, placed: readonly PlacedBox[], sizeM: { w: number; d: number },
  role: FurnitureRole, pointM: { x: number; z: number }, keepClear: readonly Rect[] = [],
): { x: number; y: number; rotation: number } | null {
  if (role === 'kitchen_set') return null
  const model = roomModel(geometry)
  const size = { w: sizeM.w > 0 ? sizeM.w : 0.6, d: sizeM.d > 0 ? sizeM.d : 0.6 }
  const taken: Rect[] = placed
    .filter((p) => p.role !== 'rug' && !p.hung)
    .map((p) => ({ x: p.x / 1000, z: p.y / 1000, w: p.w, d: p.d, rotation: p.rotation }))
    .concat(keepClear)
  const tall = TALL_ROLES.has(role)
  const free = (r: Rect) => model.inside(r)
    && (role === 'rug' || !taken.some((t) => overlaps(r, t, 0)))
    && !blocksOpening(r, tall, model, { doors: true, windows: false })
  const near = nearestWallAlong(geometry, pointM)
  const wall = near ? model.walls.find((w) => w.id === near.wallId) : undefined
  const turn = wall ? Math.atan2(wall.nx, wall.nz) : 0
  const mm = (r: Rect) => ({ x: Math.round(r.x * 1000), y: Math.round(r.z * 1000), rotation: r.rotation })

  if (WALL_ROLES.has(role) && wall && near) {
    const out = size.d / 2 + WALL_GAP
    const half = size.w / 2 + WALL_GAP
    // The wall nearest the tap first, then the others by how near the tap they are: with only a door's
    // swing left on the tapped wall, the usual menu rule took a spot in the swing (phone QA 2026-12, K7:
    // the bed was put in front of the door).
    const byNearness = (w: Wall) => {
      const along = (pointM.x - w.midX) * w.dirX + (pointM.z - w.midZ) * w.dirZ + w.length / 2
      const q = onWall(w, Math.min(w.length, Math.max(0, along)), 0)
      return { w, along, dist: w.id === wall.id ? -1 : Math.hypot(pointM.x - q.x, pointM.z - q.z) }
    }
    for (const { w, along: tapAlong } of model.walls.map(byNearness).sort((a, b) => a.dist - b.dist)) {
      const L = w.length
      const wTurn = Math.atan2(w.nx, w.nz)
      const start = Math.min(L - half, Math.max(half, w.id === wall.id ? near.alongMm / 1000 : tapAlong))
      for (let k = 0; k * 0.1 <= L; k++) {
        for (const sign of k === 0 ? [1] : [1, -1]) {
          const along = start + sign * k * 0.1
          if (along < half - 1e-9 || along > L - half + 1e-9) continue
          const c = onWall(w, along, out)
          const r = { x: c.x, z: c.z, w: size.w, d: size.d, rotation: wTurn }
          if (free(r)) return mm(r)
        }
      }
    }
    return null
  }
  // Right on the tap, else the nearest free place round it, in rings 10 cm apart.
  for (let ring = 0; ring <= 30; ring++) {
    const n = ring === 0 ? 1 : 8 * ring
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI
      const r = { x: pointM.x + Math.cos(a) * ring * 0.1, z: pointM.z + Math.sin(a) * ring * 0.1, w: size.w, d: size.d, rotation: turn }
      if (free(r)) return mm(r)
    }
  }
  return null
}
