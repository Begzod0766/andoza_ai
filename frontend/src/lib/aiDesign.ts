import { nanoid } from 'nanoid'
import type { AiDesignPlan, Room } from '@/lib/api'
import type { CatalogFurniture } from '@/lib/api'
import { useRoomStore } from '@/store/roomStore'
import type { DesignState, PlacedFurniture, PlacedLight, RoomGeometry } from '@/store/roomStore'
import { FLOOR_PATTERN_DEFS } from '@/lib/floorGeometry'
import type { FloorPatternId } from '@/lib/floorGeometry'
import { lightType } from '@/lib/lightCatalog'
import type { LightTypeId } from '@/lib/lightCatalog'
import { floorLampSpot, lightSpot, roomModel, type ClearZone, type Rect } from '@/lib/aiDesignLayout'
import { storageFront, type Piece } from '@/lib/furnitureGroups'
import { fixtureFloor, type Fixtures } from './spaceObstacles'
import { layoutFurniture } from '@/lib/furnitureLayout'
import { WARDROBE_NAME, inferRole, isRole, type FurnitureRole } from '@/lib/furnitureRole'
import { isHung, isOffFloor } from '@/lib/furnitureMount'
import { overheadZone, ownRow, shelfModels, type LayoutRow, type OwnModels } from '@/lib/ownModels'
import { namedPieces } from '@/lib/madePiece'
import { madePlaced } from '@/lib/madePlaced'
import { measuredFootprints } from '@/lib/measuredFootprints'
import { shownFurniture } from '@/lib/shownFurniture'
import { isHidden, ownedStatus } from '@/lib/ownedItems'
import { catalogRoomType } from '@/lib/roomType'
import { withFlatOpenings } from '@/lib/layoutOpenings'
import { ceilingFitScale, ceilingFitSize } from '@/lib/modelSize'
import { roomFixturePoints, withFixturePoints } from '@/lib/plumbingPoints'
import { isShopFloor } from '@/lib/api/ai'
import type { AppliedSurfaces } from '@/store/types'
import { shopFloorPattern, wallpaperRepeatX } from '@/lib/shopSurfaceTexture'
import { applyShopFloorProduct } from '@/features/studio/applyShopFloorProduct'
import { applyWallpaperRapport } from '@/features/studio/wallpaperRapport'

/** Which parts of a plan to apply. Everything is on by default; the reader may switch parts off. */
export interface DesignParts { walls: boolean; floor: boolean; lights: boolean; furniture: boolean }
export const ALL_PARTS: DesignParts = { walls: true, floor: true, lights: true, furniture: true }

/** The room as it was, to put back. */
export interface DesignSnapshot {
  designState: DesignState
  lights: PlacedLight[]
  furniture: PlacedFurniture[]
  /** The shop products linked for the estimate: a design's floor and paint change them (spec 2026-12-18). */
  surfaces?: AppliedSurfaces
}

export function snapshotDesign(): DesignSnapshot {
  const s = useRoomStore.getState()
  return structuredClone({ designState: s.designState, lights: s.lights, furniture: s.furniture, surfaces: s.surfaces })
}

export function restoreDesign(snapshot: DesignSnapshot): void {
  const s = useRoomStore.getState()
  useRoomStore.setState({
    designState: snapshot.designState,
    lights: snapshot.lights,
    furniture: snapshot.furniture,
    ...(snapshot.surfaces && { surfaces: snapshot.surfaces }),
    plumbing: roomFixturePoints(s, snapshot.furniture),
    isDirty: true,
  })
}

export interface AppliedCounts { walls: boolean; floor: boolean; lights: number; furniture: number
  /** Pieces left out because there was no clean place for them (the total of `dropped`). */
  skipped: number
  /** Bedroom furniture was applied, but the room still has no usable bed. */
  missingBed?: boolean
  /** What was left out, by name, with how many and the role it was asked for as. */
  dropped: Array<{ name: string; count: number; role: FurnitureRole }>
  /** What was put in the room, by name (a stand-in by its own), with how many: chairs round a table count each. */
  placed: Array<{ name: string; count: number }>
  /** The pieces that did not fit and were swapped for a smaller one of their kind, each swap once, with how many. */
  swapped: Array<{ from: string; to: string; count: number }>
  /** The plan's lights that were put in the room, in its order (`lights` of them). */
  placedLights: AiDesignPlan['lights']
  /** The lights left out, by type, with how many: a floor lamp with nowhere clear to stand. */
  droppedLights: Array<{ type: string; count: number }>
  /** Ceiling lights left out because the user's own ceiling light already hangs there. */
  ownLightsKept: Array<{ type: string; count: number }> }

const FALLBACK_SIZE = { w: 0.9, d: 0.7 }

/** A catalog category that is a floor covering: such a piece is a rug whatever its name or the plan says. */
const RUG_CATEGORY = /gilam|rug|carpet|kovrolin/i

// These catalogue sets were filed as "boshqa" without a height. Even if AI
// calls one decor, its back belongs on a wall and its doors need usable space.
const HALL_STORAGE = /yo['’‘ʻ`]?lak\s+mebeli|прихож|hallway|cabinet/i
const WORKSTATION = /ish\s+joyi|рабочее место|workstation/i
const TV_SET = /televizor|телевизор|\btv\s+unit/i
const TALL_PIECES = /shkaf|garderob|vitrina|stellaj|kitob|javon|pianino|bufet|komod|wardrobe|bookcase|шкаф|гардероб/i

function roleOf(p: AiDesignPlan['furniture'][number], item: LayoutRow | undefined): FurnitureRole {
  if (item?.role) return item.role
  const name = item?.name_uz || p.name
  const catalogRole = inferRole(item?.category, name)
  if (item && RUG_CATEGORY.test(item.category)) return 'rug'
  if (catalogRole === 'wardrobe' || catalogRole === 'shelf') return catalogRole
  if (TV_SET.test(name)) return 'tv_unit'
  if (HALL_STORAGE.test(name)) return 'shelf'
  if (WORKSTATION.test(name)) return 'desk'
  if (isRole(p.role) && p.role !== 'decor') return p.role
  if (/\b(divan|sofa)\b|диван/i.test(name)) return 'sofa'
  return catalogRole
}

/** A piece at least this tall reaches a window's sill, so it stands in front of the glass (centimetres). */
const SILL_CM = 90

/**
 * Would this piece stand in the light of a window? One hung on the wall does. Otherwise its measured
 * height decides when the catalog has it (models uploaded since heights were measured); the older ones,
 * with no height, are judged by what they are called.
 */
function tallOf(item: LayoutRow | undefined): boolean {
  if (!item) return false
  if (item.placement === 'devor') return true
  if (item.height_cm != null && item.height_cm > 0) return item.height_cm >= SILL_CM
  return HALL_STORAGE.test(item.name_uz) || WORKSTATION.test(item.name_uz) || TV_SET.test(item.name_uz) || TALL_PIECES.test(`${item.category} ${item.name_uz}`)
}

/**
 * A catalog item's footprint in metres (the catalog stores centimetres), and whether it is tall.
 * It is the size the studio draws: a model taller than the ceiling (`ceilingMm`) is drawn shrunk to
 * fit under it, footprint and all (`ceilingFitSize`), so a 3.51 m TV unit 2.75 m tall is laid out
 * 3.04 m wide in a 2.4 m room, not dropped as too wide for a wall it fits. Only when the catalog
 * knows the height: with none the drawn size cannot be told before the model is loaded, and the
 * catalog's footprint is used.
 */
function sizeOf(item: LayoutRow | undefined, ceilingMm?: number): { w: number; d: number; tall: boolean; heightM?: number } {
  const tall = tallOf(item)
  if (!(item?.footprint_w && item.footprint_d)) return { ...FALLBACK_SIZE, tall }
  const size = { w: item.footprint_w / 100, d: item.footprint_d / 100, tall,
    heightM: item.placement !== 'devor' && item.height_cm && item.height_cm > 0 ? item.height_cm / 100 : undefined }
  return ceilingMm ? ceilingFitSize(size, item.height_cm ? item.height_cm / 100 : undefined, ceilingMm) : size
}

/**
 * The pieces that, when they do not fit, are tried again as a smaller one of their kind: the main ones,
 * and a rug too big for the room (it lies under the rest, so a smaller one moves nothing else).
 */
const SWAP_ROLES: FurnitureRole[] = ['bed', 'wardrobe', 'sofa', 'tv_unit', 'rug']
/** How many smaller pieces are tried for each one left out: each try lays out the whole room again. */
const SWAP_TRIES = 5

type Layout = ReturnType<typeof layoutFurniture>
type Swap = { from: string; to: string }

/** The same swap made more than once (two wardrobes of one kind) as one entry, with how many, in first-made order. */
export function countSwaps(swaps: Swap[]): AppliedCounts['swapped'] {
  const out = new Map<string, AppliedCounts['swapped'][number]>()
  for (const { from, to } of swaps) {
    const key = `${from}|${to}`
    out.set(key, { from, to, count: (out.get(key)?.count ?? 0) + 1 })
  }
  return [...out.values()]
}

/** A children's piece, by name: the backend's `_KIDS_NAME`. */
const KIDS_NAME = /bolalar|детск|kids/i

/**
 * The catalog's pieces that could stand in for `piece`: the same role (for a wardrobe, one named as a
 * wardrobe for clothes), a 3-D model, a smaller footprint, standing on the floor and made for this
 * room (or for every room; with no room type, any); a children's piece only in a children's room. Those sharing a style with it come first (an
 * unstyled piece suits every style), then the largest, so a double bed gives way to the next size
 * down, not a cot; among those, ones made for this very room before ones for every room.
 */
function smallerOfKind(piece: Piece, catalog: CatalogFurniture[], roomType?: string, ceilingMm?: number): CatalogFurniture[] {
  const original = catalog.find((c) => c.id === piece.id)
  // A kitchen cabinet needs door clearance too, but cannot be replaced by clothes storage.
  if (piece.role === 'wardrobe' && (roomType === 'oshxona' || original?.room_type === 'oshxona')) return []
  const styles = original?.styles ?? []
  const room = catalogRoomType(roomType)
  // Drawn sizes, as `piece`'s is: smaller as the studio will draw both.
  const area = (c: CatalogFurniture) => {
    const { w, d } = sizeOf(c, ceilingMm)
    return w * d
  }
  const sameStyle = (c: CatalogFurniture) => styles.length === 0 || !c.styles?.length || c.styles.some((s) => styles.includes(s))
  return catalog
    .filter((c) => c.glb_url && c.id !== piece.id && c.footprint_w && c.footprint_d && area(c) < piece.w * piece.d - 1e-9
      && c.placement === 'pol' && (room === undefined || c.room_type === null || c.room_type === room)
      && (piece.role !== 'sofa' || piece.w < 1.9 || c.footprint_w >= 190)
      && (piece.role !== 'tv_unit' || TV_SET.test(c.name_uz))
      && (roomType === 'bolalar' || !KIDS_NAME.test(c.name_uz))
      && (piece.role === 'wardrobe' ? WARDROBE_NAME.test(c.name_uz) : roleOf({ id: c.id, name: c.name_uz }, c) === piece.role))
    .sort((a, b) => Number(sameStyle(b)) - Number(sameStyle(a)) || area(b) - area(a)
      || Number(b.room_type !== null) - Number(a.room_type !== null))
}

/**
 * The layout, with each main piece it left out (a bed, wardrobe, sofa or rug too big for the room)
 * swapped for a smaller one of its kind from the catalog: the first that is placed with the room's
 * pieces worth more overall (`weight`: the room's main piece outweighs all the rest, and in a bedroom a
 * wardrobe outweighs a nightstand) is kept. A piece with no such stand-in stays left out.
 */
function layoutWithSwaps(
  pieces: Piece[], catalog: CatalogFurniture[], roomType: string | undefined, layout: (ps: Piece[]) => Layout,
  ceilingMm?: number,
): Layout & { swapped: Swap[] } {
  let current = pieces
  let best = layout(current)
  const swapped: Swap[] = []
  for (let i = 0; i < current.length; i++) {
    const piece = current[i]
    if (!SWAP_ROLES.includes(piece.role) || best.placed.some((p) => p.piece === piece)) continue
    const options = smallerOfKind(piece, catalog, roomType, ceilingMm)
    const tries = options.slice(0, SWAP_TRIES)
    if (piece.role === 'bed' && options.length > SWAP_TRIES) {
      // Several near-identical double beds can exhaust the retry budget. Keep
      // one extra attempt for a narrow model alongside a through passage.
      const width = (c: CatalogFurniture) => Math.min(c.footprint_w!, c.footprint_d!)
      const narrowest = options.reduce((best, c) => width(c) < width(best) ? c : best)
      if (!tries.includes(narrowest)) tries.push(narrowest)
    }
    for (const c of tries) {
      const swap: Piece = { id: c.id, name: c.name_uz, role: piece.role, ...sizeOf(c, ceilingMm) }
      const trial = current.map((p, k) => (k === i ? swap : p))
      const next = layout(trial)
      if (next.placed.some((p) => p.piece === swap) && next.weight > best.weight) {
        current = trial
        best = next
        swapped.push({ from: piece.name, to: swap.name })
        break
      }
    }
  }
  return { ...best, swapped }
}

/** A room's design, its lights and its furniture: what a design replaces. */
export interface RoomDesign {
  designState: DesignState
  furniture: PlacedFurniture[]
  lights: PlacedLight[]
  /** The room's shop product links (the store's `surfaces`): a shop floor and a shop paint are linked here. */
  surfaces?: AppliedSurfaces
}

/** A room has one of these; a second sofa or bed is a repeat, not a design (mirrors ONE_PER_ROOM in ai_designer.py). */
export const ONE_PER_ROOM_ROLES: readonly FurnitureRole[] = ['sofa', 'bed']

/** How near a design's ceiling light may come to one the user hung, mm: closer, the two overlap. */
const OWN_LIGHT_CLEARANCE_MM = 600

/** A piece hung lower than this, metres, leaves no floor to use: the room is laid out as if it stood there. */
const LOW_HUNG_M = 0.4

/**
 * Puts the chosen parts of a plan into a room, on top of what is there, and gives back the room it
 * makes, with what was applied; it changes neither `prev` nor the store, so a room that is not open
 * can be designed too. The wall finish and the floor are replaced, and an earlier design's lights and
 * furniture are replaced: the user's own stay, and new pieces avoid them. Furniture is laid out in
 * groups (`layoutFurniture`), the room's main group, from `roomType`, first; the lights after it, so a
 * floor lamp keeps off the furniture.
 *
 * `ceilingMm` is the room's ceiling height (the store's `ceilingHeight`): pieces are laid out at the
 * size the studio draws them, and one taller than the ceiling is drawn smaller (`sizeOf`). Without
 * it, at the catalog's size.
 *
 * `own` is the user's own models, which the catalog does not know: without it, one standing in the room is
 * taken for a small table, and the design's pieces are put into it. Under what hangs on a wall or from the
 * ceiling, whosever it is, there goes only what stays below its bottom edge (`overheadZone`). `drawn` is how high
 * the pieces of the open room were drawn, for those on a wall whose height the catalog does not have.
 */
export function designRoomState(
  prev: RoomDesign, geometry: RoomGeometry, plan: AiDesignPlan, parts: DesignParts, catalog: CatalogFurniture[], roomType?: string,
  ceilingMm?: number, fixtures: Fixtures = {}, own: OwnModels = new Map(), drawn: ReadonlyMap<string, { h?: number }> = new Map(),
): RoomDesign & { applied: AppliedCounts } {
  const applied: AppliedCounts = { walls: false, floor: false, lights: 0, furniture: 0, skipped: 0, dropped: [], placed: [], swapped: [], placedLights: [], droppedLights: [], ownLightsKept: [] }
  let designState = prev.designState
  let furniture = prev.furniture
  let lights = prev.lights
  let surfaces = prev.surfaces

  if (parts.walls && plan.walls.main) {
    const main = plan.walls.main
    // A finish for every wall clears the walls' own ones (as the store's setWallCovering('ALL') does).
    // A shop wallpaper goes on as the ring's shop pick does (one picture per roll width; the estimate
    // prices it by its URL); a shop paint is linked for every wall, as the paint picker links it.
    const wallCoverings: DesignState['wallCoverings'] = {
      ALL: main.type === 'paint'
        ? { kind: 'paint', color: main.color }
        : main.type === 'shop_oboy'
          ? { kind: 'texture', url: main.url, color: '#ffffff', repeatX: wallpaperRepeatX(main.width_cm), repeatY: 1.0, offsetX: 0, offsetY: 0, rotation: 0 }
          : { kind: 'oboy', patternId: main.pattern, baseColor: main.base_color, accentColor: main.accent_color },
    }
    if (main.type === 'paint' && main.material_id) {
      // The walls' own links go with their own coverings: the estimate would read them before ALL.
      const wallIds = new Set(geometry.walls.map((w) => w.id))
      const kept = Object.fromEntries(Object.entries(surfaces ?? {}).filter(([k]) => !wallIds.has(k)))
      surfaces = { ...kept, ALL: main.material_id }
    }
    if (plan.walls.accent) wallCoverings[plan.walls.accent.wall] = { kind: 'paint', color: plan.walls.accent.color }
    designState = { ...designState, wallCoverings }
    if (plan.trim) {
      // Only the parts the plan names: an AI plan may leave out the ceiling or the skirting.
      const { skirting, cornice } = plan.trim
      let { ceiling } = plan.trim
      // An AI plan keeping the room's ceiling design sends no settings: the user's own stay.
      const current = designState.ceiling
      if (ceiling && !ceiling.settings && current?.design === ceiling.design) ceiling = current
      designState = {
        ...designState,
        ...(ceiling && { ceiling }),
        ...(skirting && { skirting }),
        ...(cornice !== undefined && { cornice }),
      }
    }
    applied.walls = true
  }

  if (parts.floor && isShopFloor(plan.floor)) {
    // A shop floor: its kind, its own face at its size (the hand pick's, without the photo's shape,
    // which applyDesignPlan reads after), and the product linked for the estimate.
    const floorType = plan.floor.floor_type as DesignState['floorType']
    designState = {
      ...designState,
      floorType,
      floorConfigured: true,
      floorTexture: null,
      floorPattern: shopFloorPattern(plan.floor.material, floorType, null, null),
    }
    surfaces = { ...(surfaces ?? {}), floor: plan.floor.id }
    applied.floor = true
  } else if (parts.floor && plan.floor) {
    const known = FLOOR_PATTERN_DEFS.some((d) => d.id === plan.floor!.pattern)
    designState = {
      ...designState,
      floorType: plan.floor.type as DesignState['floorType'],
      floorConfigured: true,
      floorTexture: null,
      floorPattern:
        known && plan.floor.pattern
          ? { id: plan.floor.pattern as FloorPatternId, settings: plan.floor.tint ? { baseColor: plan.floor.tint } : {} }
          : null,
    }
    applied.floor = true
  }

  const bare = roomModel(geometry)
  const fixed = fixtureFloor(geometry, bare, { ...fixtures, designState, lights: lights.filter(l => !parts.lights || !l.fromDesign) })
  const blocked = [...fixed.solid, ...fixed.access]
  const byId = new Map(catalog.map((c) => [c.id, c]))
  const emptyMade = [...own].flatMap(([id, m]) => (m.empty ? [id] : []))
  /** What stands in the room of a list of its pieces. */
  const here = (list: PlacedFurniture[]) => madePlaced(shownFurniture({ furniture: list, emptyMade }), (id) => own.get(id)).filter((f) => !isHidden(f))
  const itemOf = (f: PlacedFurniture): LayoutRow => byId.get(f.furniture_id) ?? ownRow(f, own.get(f.furniture_id))
  function footprint(f: PlacedFurniture, item = itemOf(f)): Rect {
    const size = sizeOf(item, own.get(f.furniture_id)?.made ? undefined : ceilingMm)
    const k = f.scaleOverride ?? 1
    return { x: f.x / 1000, z: f.y / 1000, w: f.lengthCm ? f.lengthCm / 100 : size.w * k, d: size.d * k, rotation: f.rotation }
  }
  /** What is over the floor, on a wall or the ceiling: in nobody's way but the tall ones'. */
  const aloft = new Set<string>()
  const overhead: ClearZone[] = []
  for (const f of here(furniture)) {
    if (!isOffFloor(f)) continue
    const item = itemOf(f)
    const model = own.get(f.furniture_id)
    const h = model?.h ?? (item.height_cm ?? 0) / 100
    // A shop's piece of no known height is as high as it was drawn, if it was: the ceiling may have pushed it down its wall.
    const high = h ? h * (model?.made ? 1 : ceilingFitScale(1, h, ceilingMm ?? 0)) * (f.scaleOverride ?? 1) : isHung(f) ? drawn.get(f.id)?.h ?? 0 : 0
    const zone = overheadZone(f, footprint(f, item), high, geometry, ceilingMm)
    if (zone && zone.sillM < LOW_HUNG_M) continue
    aloft.add(f.id)
    if (zone) overhead.push(zone)
  }
  const model = overhead.length ? { ...bare, clear: [...bare.clear, ...overhead] } : bare

  if (parts.furniture) {
    // An earlier design's pieces go before the new ones are placed, so they neither stay nor
    // crowd the new ones out; the user's own stay, and the new ones avoid them.
    const kept = furniture.filter((f) => !f.fromDesign)
    // The scan's pieces taken out or swapped are gone from the room: they take no floor and no role.
    const standing = here(kept)
    const ownedRoles = new Set<FurnitureRole>(kept.filter((f) => ownedStatus(f) === 'stays').map((f) => {
      const row = itemOf(f)
      return row.role ?? inferRole(row.category, row.name_uz)
    }))
    const underlay = [...blocked]
    const taken: Rect[] = standing.flatMap((f) => {
      if (aloft.has(f.id)) return []
      const item = itemOf(f)
      const rect = footprint(f, item)
      const role = roleOf({ id: f.furniture_id, name: f.name ?? '' }, item)
      if (role === 'rug') { underlay.push(rect); return [] }
      return role === 'wardrobe' || role === 'shelf' ? [rect, storageFront(rect)] : [rect]
    })
    const all: Piece[] = plan.furniture.map((p) => {
      const item = byId.get(p.id)
      return { id: p.id, name: p.name, role: roleOf(p, item), ...sizeOf(item, ceilingMm) }
    })
    // An owned sofa or bed that stays is the room's one: the design adds no second.
    const ownedDropped = all.filter((p) => ONE_PER_ROOM_ROLES.includes(p.role) && ownedRoles.has(p.role))
    const pieces = all.filter((p) => !ownedDropped.includes(p))
    const lay = (ps: Piece[], room = model, round: Rect[] = []) => layoutWithSwaps(ps, catalog, roomType, (qs) => layoutFurniture(
      qs, room, roomType, [...taken, ...fixed.solid, ...round], [...fixed.access, ...round.map(storageFront)], underlay), ceilingMm)
    let laid = lay(pieces)
    // The table goes into a kitchen before the set. Where only what hangs there then leaves the set no wall, the
    // set goes first, and the table round it.
    const set = pieces.find((p) => p.role === 'kitchen_set')
    const has = ({ placed }: typeof laid) => placed.some(({ piece }) => piece === set)
    if (set && overhead.length && !has(laid) && has(lay(pieces, bare))) {
      const first = lay([set])
      const rest = lay(pieces.filter((p) => p !== set), model, first.placed.map((p) => p.rect))
      if (has(first)) laid = { ...rest, placed: [...first.placed, ...rest.placed] }
    }
    const { placed, dropped, swapped } = laid
    // Each placed piece is its own entry, chairs round a table too (they share one plan line). Each
    // carries its catalog name and price, as the store's placeFurniture snapshots them: the estimate
    // reads only the room's own saved state.
    furniture = [...kept, ...placed.map(({ piece, rect }) => {
      const entry = byId.get(piece.id)
      const f: PlacedFurniture = {
        id: nanoid(), furniture_id: piece.id, x: rect.x * 1000, y: rect.z * 1000, rotation: rect.rotation, fromDesign: true,
      }
      return entry ? { ...f, name: entry.name_uz, unitPriceUzs: entry.price_uzs ?? undefined } : f
    })]
    applied.furniture = placed.length
    if (roomType === 'yotoqxona' && !placed.some(({ piece }) => piece.role === 'bed')
      && !standing.some((f) => roleOf({ id: f.furniture_id, name: f.name ?? '' }, itemOf(f)) === 'bed')) {
      applied.missingBed = true
    }
    // A swap's stand-in is placed, so whatever is left out is a piece of the plan's own.
    applied.dropped = [
      ...dropped.map((d) => ({ ...d, role: pieces.find((p) => p.name === d.name)?.role ?? 'decor' })),
      ...ownedDropped.map((p) => ({ name: p.name, count: 1, role: p.role })),
    ]
    applied.swapped = countSwaps(swapped)
    const times = new Map<string, number>()
    for (const { piece } of placed) times.set(piece.name, (times.get(piece.name) ?? 0) + 1)
    applied.placed = [...times].map(([name, count]) => ({ name, count }))
    applied.skipped = dropped.reduce((s, d) => s + d.count, 0) + ownedDropped.length
  }

  // After the furniture, so a floor lamp can keep off it: the design's pieces and the user's own.
  if (parts.lights) {
    // An earlier design's lights go; the user's own stay (and new ones are added beside them).
    lights = lights.filter((l) => !l.fromDesign)
    const ownOnCeiling = lights.filter((l) => { const m = lightType(l.type).mount; return m !== 'wall' && m !== 'floor' })
    // A rug lies under things, and a piece that hangs is above them (but for a low one): a lamp may stand there.
    const sofas: Rect[] = []
    const solid: Rect[] = here(furniture).filter((f) => !aloft.has(f.id)).flatMap((f) => {
      const item = itemOf(f)
      if ((item.placement === 'devor' && !isOffFloor(f)) || RUG_CATEGORY.test(item.category) || (item.role ?? inferRole(item.category, item.name_uz)) === 'rug') return []
      const rect = footprint(f, item)
      const requested = plan.furniture.find((p) => p.id === f.furniture_id)
      const role = roleOf(requested ?? { id: f.furniture_id, name: f.name ?? '' }, item)
      if (role === 'wardrobe' || role === 'shelf') return [rect, storageFront(rect)]
      if (role === 'sofa' && (!roomType || roomType === 'mehmonxona')) sofas.push(rect)
      return [rect]
    })
    solid.push(...blocked)
    const nthByZone = new Map<string, number>()
    for (const light of plan.lights) {
      const type = lightType(light.type)
      const key = `${light.zone}:${type.mount === 'wall'}`
      const nth = nthByZone.get(key) ?? 0
      nthByZone.set(key, nth + 1)
      let spot = lightSpot(light.zone, type.mount, model, nth)
      if (type.mount === 'floor' && model.walls.length) {
        const at = { x: (spot.xMm - model.offsetMm.x) / 1000, z: (spot.zMm - model.offsetMm.z) / 1000 }
        const moved = floorLampSpot(at, type.sizeM, light.zone, model, solid, sofas)
        // Nowhere clear of the furniture, the doors and the walls: the lamp is left out, and said to be.
        if (!moved) {
          const left = applied.droppedLights.find((d) => d.type === type.id)
          if (left) left.count++
          else applied.droppedLights.push({ type: type.id, count: 1 })
          continue
        }
        spot = { xMm: Math.round(moved.x * 1000 + model.offsetMm.x), zMm: Math.round(moved.z * 1000 + model.offsetMm.z) }
        // The next floor lamp keeps off this one (two in one corner would share its spot).
        solid.push({ x: moved.x, z: moved.z, w: type.sizeM.w, d: type.sizeM.d, rotation: 0 })
      }
      // A ceiling light the user hung near this spot keeps it: the two would overlap on the ceiling.
      if (type.mount !== 'wall' && type.mount !== 'floor' && ownOnCeiling.some((l) => Math.hypot(l.xMm - spot.xMm, l.zMm - spot.zMm) < OWN_LIGHT_CLEARANCE_MM)) {
        const kept = applied.ownLightsKept.find((d) => d.type === type.id)
        if (kept) kept.count++
        else applied.ownLightsKept.push({ type: type.id, count: 1 })
        continue
      }
      lights = [...lights, { id: nanoid(), type: type.id as LightTypeId, ...spot, ...(light.colorK && light.colorK >= 1800 && light.colorK <= 9000 ? { colorK: light.colorK } : {}), fromDesign: true }]
      applied.placedLights.push(light)
      applied.lights++
    }
  }
  return { designState, furniture, lights, applied, ...(surfaces !== prev.surfaces && { surfaces }) }
}

/** Do two lists hold the very same items, in the same order? */
function sameItems<T>(a: T[], b: T[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/**
 * Puts the chosen parts of a plan into the open room (`designRoomState` on the store's room, written
 * back in one step, so it is one step to undo). Returns what was applied; `restoreDesign(snapshot)`
 * undoes it.
 *
 * `flat` is the apartment's rooms (the studio's `['apt-rooms']`) and the open room's id: a door its
 * neighbour stores in the wall they share is laid out around too (`withFlatOpenings`). Only the
 * layout sees it; the store's geometry is not changed.
 */
export function applyDesignPlan(
  plan: AiDesignPlan, parts: DesignParts, catalog: CatalogFurniture[], roomType?: string,
  flat?: { roomId: string; rooms: readonly Room[] },
): AppliedCounts {
  const store = useRoomStore.getState()
  const prev: RoomDesign = { designState: store.designState, furniture: store.furniture, lights: store.lights, surfaces: store.surfaces }
  const geometry = flat ? withFlatOpenings(store.geometry, flat.roomId, flat.rooms, store.layoutPos) : store.geometry
  const { applied, ...next } = designRoomState(prev, geometry, plan, parts, catalog, roomType, store.ceilingHeight, store, shelfModels(), measuredFootprints)
  const changed = next.designState !== prev.designState || (next.surfaces ?? prev.surfaces) !== prev.surfaces
    || !sameItems(next.furniture, prev.furniture) || !sameItems(next.lights, prev.lights)
  // A fixture the design placed brings its drain and water points (spec 2026-11-08), in the same update.
  if (changed) useRoomStore.setState({ ...next, plumbing: withFixturePoints(store.plumbing, namedPieces(store, next.furniture), catalog, store.geometry), isDirty: true })
  // Then what a hand pick does once the photo's shape is known: a wallpaper's rapport down the wall, a
  // floor's face turned to run down the plank (both no-ops when there is nothing to change).
  const main = plan.walls.main
  if (parts.walls && main?.type === 'shop_oboy') void applyWallpaperRapport(main.url, main.width_cm, main.rapport_cm)
  if (parts.floor && isShopFloor(plan.floor)) void applyShopFloorProduct(plan.floor.material)
  return applied
}
