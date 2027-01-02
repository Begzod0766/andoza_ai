// ─── Domain types ────────────────────────────────────────────────────────────
//
// Shared shapes for the room store. Split out of roomStore.ts so every slice
// (and every consumer importing a type from '@/store/roomStore') can depend
// on these without depending on the store's state/actions shape itself.

import type { FurnitureCategory, FurniturePlacement } from '@/lib/furnitureCatalog'
import type { CeilingDesignId, CeilingSettings } from '@/lib/ceilingDesigns'
import type { FloorPatternState } from '@/lib/floorGeometry'
import type { TrimState } from '@/lib/trimProfiles'
import type { PlasterState } from '@/lib/plasterLayer'
import type { DemolitionState, DemolitionSuggestions, ScreedState } from '@/lib/demolition'
import type { ExistingFinish } from '@/lib/existingFinish'
import type { WallDecal } from '@/lib/wallMural'
import type { RiserAt } from '@/lib/plumbingRuns'

export interface WallElement {
  id: string
  type: 'eshik' | 'deraza' | 'balkon'
  width: number
  height: number
  sill_height: number
  /** Millimetres from the wall's position-0 end to the opening's LEFT EDGE —
   *  the low-position side, so the opening spans `position … position + width`.
   *  "Position 0" is `vertices[i]` for a polygon edge (planPolygon.ts), or the
   *  along-axis minimum for the legacy A/B/C/D rectangle.
   *
   *  NOT the same quantity as the API's `WallElement.position`, which is the
   *  opening's CENTRE as a 0..1 fraction (see backend/app/schemas/room.py).
   *  Left edge here because every consumer in the studio wants it — drag
   *  clamping, the panel/plank splitters, the overlap guides — and a centre
   *  would have them all add `width/2` back. Converted once at the API
   *  boundary by `apiPositionToStoreMm` / `storeElementToApiPosition`
   *  (lib/wallPositions.ts); nothing else should convert between the two. */
  position: number
  /** Whether `position` still needs auto-placement (centered/auto-spread by
   *  resolveElementPositions) rather than being honored as-is.
   *  `true` = not yet explicitly positioned by the user — auto-place it.
   *  `false`, or absent on an element with `position > 0` = explicit: honor
   *  `position` exactly, including a legitimate `0` (e.g. dragged flush into
   *  a corner). Absent on legacy elements saved before this flag existed —
   *  see resolveElementPositions in wallPositions.ts for the exact fallback
   *  rule that keeps their old behavior unchanged. */
  positionAuto?: boolean
  // ── Door leaf. All optional: openings saved before the 3D door existed
  //    carry none, and fall back to a closed, left-hung, wooden leaf. ──
  /** Hinge jamb, in the wall's own frame. */
  hinge?: 'left' | 'right'
  /** How far the leaf stands open, degrees; 0 is shut. Which way it opens is
   *  `swing` (see `signedOpenAngle` in lib/doorKinds). For a sliding door it
   *  is how far the panel has slid, as a share of MAX_SWING. */
  openAngle?: number
  /** Door only: what hangs in the doorway (lib/doorKinds). Absent on doors
   *  saved before the AR scanner sent it — one hinged leaf. With `hinge`, the
   *  side a sliding panel slides toward. */
  doorKind?: 'opening' | 'hinged' | 'double_hinged' | 'sliding' | 'double_sliding'
  /** Door only: into the room (default), out of it, or both ways (drawn as
   *  into the room). */
  swing?: 'in' | 'out' | 'both'
  leafColor?: string
  /** Window only: number of casement leaves. Defaults by width. */
  sashes?: 1 | 2
  /** Window only: type id from the windowStyles catalog (sash/transom layout). */
  styleId?: string
  /** A shop's door or window picked for this opening («Do'kondan tanlang», 2026-12-14,
   *  lib/shopOpenings): the product the estimate prices by the piece, and its photo the 3D lays
   *  on the leaf or in the window. Cleared when a built-in style is picked. */
  shopMaterialId?: string
  shopPhotoUrl?: string
  // ── Render-only. Set by lib/borrowedOpenings on the geometry handed to the
  //    shell renderer, NEVER on the store's geometry, so none of these is ever
  //    saved, counted by the smeta or offered to the editor. ──
  /** This opening belongs to the neighbouring room with this id and is cut
   *  here because that room's wall lies against this one across a partition.
   *  Not editable from this side. */
  borrowedFrom?: string
  /** How deep this opening's lining is, mm, when it sits in a partition shared
   *  with a neighbour: the measured gap between the two faces, so one lining
   *  spans the partition exactly. Absent means `OPENING_REVEAL_D`. */
  revealDepthMm?: number
  /** Cut the hole, but draw no lining, leaf or sash here — the room that owns
   *  the opening does. See `withNeighbourOpenings`. */
  bare?: true
  /** This room draws a doorway through a partition shared with a neighbour:
   *  its lining spans the partition (`revealDepthMm`), and a door is trimmed
   *  on BOTH faces. It is the one drawing of that doorway in the flat, so its
   *  chrome is kept even on a partition whose other chrome the sibling layer
   *  switches off. Render-only, like `bare`; see `withNeighbourOpenings`. */
  sharedPartition?: true
  /** With `sharedPartition`: the measured gap to the neighbour's face, mm,
   *  where the far-face architrave stands. Unlike `revealDepthMm` it is not
   *  floored at the leaf's minimum lining. */
  partitionGapMm?: number
}

/** A heating radiator on a wall (part D, 2026-12-06): its centre along the wall walk, mm, and its sections. */
export interface Radiator {
  id: string
  wallId: string
  positionMm: number
  sections: number
}

export interface Wall {
  id: string
  length: number
  elements: WallElement[]
}

/** RoomPlan's floor outline (mm) and the wall outline it was measured with —
 *  see lib/floorPolygon. */
export interface ScannedFloor {
  points: [number, number][]
  vertices: [number, number][]
}

export interface RoomGeometry {
  walls: Wall[]
  /** Polygon vertices [x, z] in mm, counter-clockwise. Auto-populated for 4-wall rooms. */
  vertices?: [number, number][]
  /** A LiDAR scan's floor outline; counts only while `vertices` is unchanged (lib/floorPolygon). */
  floorPolygon?: ScannedFloor
}

export type AppliedSurfaces = Record<string, string>

/** `socket_power` is a cooker's 32 A outlet on a line of its own (2026-11-18). */
export type ElectricalType = 'switch1' | 'switch2' | 'socket1' | 'socket2' | 'socket_media' | 'socket_power' | 'panel' | 'ac'

export interface PlacedElectrical {
  id: string
  type: ElectricalType
  wallId: string
  positionMm: number
  heightMm: number
}

export interface PlacedLight {
  id: string
  xMm: number  // from left wall
  zMm: number  // from back wall
  /** Fixture kind from LIGHT_TYPES. Absent on lights saved before fixture
   *  types existed — those are plain ceiling lights (DEFAULT_LIGHT_TYPE). */
  type?: string
  /** Wall a wall-mounted fixture is fixed to. Any wall id, not just A-D: a
   *  drawn or scanned room's walls are W1..Wn. */
  wallId?: string
  /** Per-fixture overrides of the catalog defaults. Absent = use the default,
   *  so changing a catalog value still moves every light the user never
   *  touched. */
  dropM?: number
  wallHM?: number
  /** Aim of a directional fixture, radians about Y. */
  rotation?: number
  /** Tilt of an aimable beam off vertical, radians. */
  tiltRad?: number
  brightnessPct?: number
  colorK?: number
  beamDeg?: number
  /** Individually switched off while the room lights are on. */
  off?: boolean
  /** Put in by a design (the AI designer or a ready-made style), not by the user: the next
   *  design applied replaces these and leaves the user's own lights alone. */
  fromDesign?: boolean
  /** Counted on the room scan's ceiling (lib/scanLights): placed by the scan review. */
  fromScan?: boolean
  /** The room's own light (from its scan): already there, so the estimate neither buys, fits nor wires it. */
  owned?: true
}

/** A scanned piece kept as a plain box (DesignState.scanBoxes). x/y and rotation as PlacedFurniture's;
 *  width runs along the rotated x axis, depth along z. */
export interface ScanBox {
  id: string
  scanIndex: number
  xMm: number
  yMm: number
  rotation: number
  widthMm: number
  depthMm: number
  heightMm: number
  /** RoomPlan's category («table», «storage»…), for its name. */
  category?: string
}

export interface PlacedFurniture {
  id: string
  furniture_id: string
  x: number
  y: number
  rotation: number
  /** Uniform scale multiplier (1.0 = catalog default size). */
  scaleOverride?: number
  /** A kitchen set cut to its wall (prod e2e 2026-11-18): its length along the wall, cm. Drawn stretched
   *  along its width to this, and priced per running metre by it (backend smeta _kitchen_set_line). */
  lengthCm?: number
  /** Per-material color tints (material name → hex). '*' = wildcard for all materials. */
  colorOverrides?: Record<string, string>
  /** Deleted/detached sub-object keys ("indexPath:name" from modelParts.ts) — pruned from the scene graph on load. */
  hiddenParts?: string[]
  /** Display name snapshot — set for user-uploaded models (see placeFurniture)
   *  so the backend smeta line reads "Jihoz: <name>" instead of a raw id. */
  name?: string
  /** Per-item price snapshot, so'm. Set for user-uploaded models at placement
   *  time (see placeFurniture) — there is no shared catalog slug to price a
   *  one-off upload by, so the price travels with the placed instance itself. */
  unitPriceUzs?: number
  /** Put in by a design (the AI designer or a ready-made style), not by the user: the next
   *  design applied replaces these and leaves the user's own pieces alone. */
  fromDesign?: boolean
  /** Hung on this wall (spec 2026-12-02): with `elevationMm`, the piece is drawn off the floor with its
   *  back on the wall. These two decide it, not the catalog's `placement`, which is read only when the
   *  piece is added — a piece put on the floor before, or whose catalog row changed since, stays put. */
  wallId?: string
  /** Hung pieces only: its bottom edge above the floor, mm (lib/furnitureMount). */
  elevationMm?: number
  /** From the room's scan (spec 2026-12-09): the owner's own piece, not bought. */
  owned?: true
  scanIndex?: number
  /** Owned and to be taken out. */
  removed?: true
  /** Owned and swapped for this placed piece (washer id on a Washer). */
  replacedBy?: string
  /** Hung from the ceiling (a chandelier, a pendant): its top is drawn at the ceiling, by the size the
   *  model is drawn at, so a new ceiling height or a resize keeps it there (lib/furnitureMount). Set when
   *  a `placement = 'shift'` piece is added; like `wallId`, the catalog is not read again. */
  onCeiling?: boolean
  /** Centred on a table. Keep the floor pose for detaching or removing the table. */
  tabletop?: { dx?: number; dy?: number; id: string; x: number; y: number; rotation: number }
}

export interface UserFurnitureEntry {
  id: string
  name: string
  emoji: string
  blobId: string
  modelPath: string  // blob URL — restored from IndexedDB on startup
  /** Server row id once the model has been saved to the account (see
   *  uploadUserModel). Absent while the upload is in flight or failed —
   *  such an entry still works locally, it just isn't durable yet. */
  serverId?: string
  /** Absolute media URL of the server copy — the restore path when the
   *  IndexedDB copy is gone (cleared site data, another device). */
  remoteUrl?: string
  /** JPEG data URL preview rendered from the model itself at import time
   *  (see modelConverter.renderThumbnail). Absent for entries imported
   *  before this existed, or when the render failed — falls back to emoji. */
  thumbnailUrl?: string
  scale: number
  sizeM: { w: number; d: number; h: number }
  hasTextures: boolean
  /** Which catalog chip the model is filed under. Optional: entries persisted
   *  before categories existed have none, and are treated as 'boshqa'. */
  category?: FurnitureCategory
  /** Where the model sits once placed. Optional: entries persisted before
   *  this existed have none, and are treated as 'pol' (floor-standing). */
  placement?: FurniturePlacement
  /** Estimated price, so'm — editable by the user, defaulted by category at
   *  import time (see estimateFurniturePriceUzs). Carried onto each placed
   *  instance as PlacedFurniture.unitPriceUzs so the smeta/hisoblagich page
   *  can price a room's own uploaded furniture, not just the built-in catalog. */
  priceUzs?: number
  /** What of it was edited here and is not confirmed by the server yet, and when, ms (lib/modelEdits). */
  unsent?: Partial<Record<'category' | 'placement' | 'priceUzs', number>>
  /** A part taken off another model: on this device only, and no model of the server's (lib/userShelf isPart). */
  part?: true
  // ── A piece made on /mebel (lib/userShelf isMade). All absent on an ordinary model. ──
  /** The server's version of the file this entry holds. */
  version?: number
  /** Which half of its project the piece is. Set = a made piece; never decide by the name. */
  mebelPart?: 'floor' | 'wall'
  /** Absent once the project is deleted: the piece stays as it last was. */
  mebelProjectId?: string
  /** `priceUzs` leaves something out (a price not entered on /mebel). */
  priceIncomplete?: boolean
  /** Has floor cabinets. */
  hasBase?: boolean
}

export type FloorType = 'parquet' | 'tile' | 'laminate' | 'concrete'

/** Flat stand-in colour for plastered walls (2-D views, swatches, estimates). */
export const PLASTER_BASE_COLOR = '#7C7E80'

export type FloorState = 'xom_beton' | 'styajka' | 'qoplama_bor' | null

export type CeilingState = 'xom' | 'suvoq' | 'tayyor' | null

export type WallCovering = (
  /** Raw plastered/concrete wall — how a room looks before any finishing. */
  | { kind: 'plaster' }
  | { kind: 'paint'; color: string }
  | { kind: 'oboy'; patternId: string; baseColor: string; accentColor: string }
  | {
      kind: 'texture'; url: string; color: string
      repeatX: number; repeatY: number; offsetX: number; offsetY: number; rotation: number
      /** 'tile' when the image is a baked wall tile rather than a paper or a
       *  photograph — glazed porcelain reflects where paper does not, and it
       *  is smooth where a papered wall still has the stucco under it. Absent
       *  on every covering written before wall tiles existed, all of which
       *  are papers. */
      finish?: 'tile'
      /** Only read when `finish === 'tile'`: how high the tile goes, mm from the floor
       *  (spec 2026-11-10). Absent, or not below the ceiling, means to the ceiling —
       *  every wall tiled before this existed. */
      tileHeightMm?: number
      /** The paint above a tile that stops below the ceiling. Default white. */
      aboveColor?: string
      /** Only with `finish === 'tile'`: the shop tile product whose photo this is (WallSection's
       *  «Do'kondan tanlang», 2026-12-13). The estimate prices those walls at its price (smeta.py
       *  _wall_tile_lines); absent, at the shops' median as before. */
      shopMaterialId?: string
    }
) & {
  /** The stage it was put on in, when that was Suvoq or Shpaklovka (spec 2026-11-18): the 3D shows
   *  it from that stage on. Absent: plaster belongs to Suvoq, anything else to Bo'yoq (stageView). */
  stage?: 'suvoq' | 'shpaklovka'
  /** Pictures on the wall face over the finish (render-only: an old mural, lib/wallMural). */
  decals?: WallDecal[]
}

export interface WallPanelSettings {
  enabled: boolean
  width: number    // mm
  height: number   // mm
  depth: number    // mm
  rotation: number // 0 = vertical (portrait), 90 = horizontal (landscape)
  gap: number      // mm between panels
  chamfer: number  // mm edge bevel radius (0 = sharp)
  color: string    // hex
}

export interface FloorTextureSettings {
  repeatX: number
  repeatY: number
  offsetX: number
  offsetY: number
  rotation: number
}

/** A kitchen backsplash (spec 2026-11-14): a tile or glass (skinali) panel on a wall, between the
 * worktop and the wall cabinets. All in mm; `startMm` from the wall's own start, as a door's `position`. */
export interface Backsplash {
  id: string
  wallId: string
  material: 'tile' | 'skinali'
  startMm: number
  lengthMm: number
  bottomMm: number
  topMm: number
  color: string
}

export interface DesignState {
  /** A bathroom's extractor fan in the estimate: on unless exactly false (spec 2026-11-10). */
  ventFan?: boolean
  /** Taking the old plumbing out, in the estimate: off unless exactly true (2026-11-13). */
  plumbingDemolition?: boolean
  /** The pipes run in the wall, so it is chased: on unless exactly false (2026-11-13). */
  pipesInWall?: boolean
  /** A water heater in the estimate: off unless exactly true (2026-11-13). */
  waterHeater?: boolean
  /** A shower with no tray, draining through a floor drain: off unless exactly true (spec 2026-11-13). */
  floorDrain?: boolean
  /** The water inlet unit (meter, filter, reducer, check valve) in the estimate: off unless exactly true (2026-11-14). */
  waterInlet?: boolean
  /** The water layout (2026-11-18): 'collector' = a line from a collector at the riser to each point; else tees. */
  waterScheme?: 'collector'
  /** Where the user said a trunk must not run (2026-11-24): a place on the walls, as the riser is kept. */
  pipeAvoid?: { water?: RiserAt; drain?: RiserAt }
  /** The water trunks' height (2026-11-24): 'floor' = 0 mm, 'high' = 1000 mm; absent = 200 mm. */
  waterTrunk?: 'floor' | 'high'
  /** A bath's and a shower's screen, drawn and priced (2026-11-18): 'glass' or 'curtain'; anything else = none. */
  bathScreen?: 'glass' | 'curtain'
  showerScreen?: 'glass' | 'curtain'
  /** The colour of the shop towel rail the user picked, per kind (2026-12-14): tints the 3D rails; absent = chrome. */
  railColors?: { water?: string; electric?: string }
  /** An electric heated floor under the tile, in the estimate: off unless exactly true (2026-11-18). */
  heatedFloor?: boolean
  /** Heating radiators (part D, 2026-12-06, lib/radiator); absent = none. */
  radiators?: Radiator[]
  /** The colour of the shop radiator the user picked (2026-12-14): tints the 3D radiators; absent = the model's own. */
  radiatorColor?: string
  /** The shop steel panel radiator's size (2026-12-15, lib/radiator radiatorPanelOf): drawn as a flat panel; absent = sections. */
  radiatorPanel?: { widthMm: number; heightMm: number }
  /** Kitchen backsplashes (spec 2026-11-14); absent = none. */
  backsplashes?: Backsplash[]
  wallCoverings: { ALL: WallCovering } & Partial<Record<string, WallCovering>>
  floorType: FloorType
  /** Set once the user actually visits Pol and picks something (handleSetFloorType).
   *  Until then floorType just holds the schema default ('parquet'), and the
   *  3D view renders a neutral placeholder instead of a full plank texture no
   *  one chose — see loadDraftState for how legacy rooms without this key
   *  are treated as already-configured so they don't lose their floor. */
  floorConfigured?: boolean
  wallPanels?: Partial<Record<string, WallPanelSettings>>
  floorTexture?: string | null
  floorTextureSettings?: FloorTextureSettings
  /** Real-geometry laying pattern for the floor (Naqsh — herringbone, chevron,
   *  Versailles, ...). Optional: rooms designed before the picker existed keep
   *  rendering the flat textured plane exactly as they always did. Persists
   *  like floorTexture: inside designState through both the localStorage
   *  partialize and the Saqlash state blob. */
  floorPattern?: FloorPatternState | null
  /** Floor skirting (plintus): which milled profile runs along the wall feet,
   *  and the height/width dialled for it. Three states, like floorPattern but
   *  with the opposite default:
   *    undefined — never touched, so the board renders with its default
   *                profile exactly as every room drew it before this picker
   *    null      — the user took the skirting off; nothing renders
   *    {...}     — that profile at those millimetres
   *  Persists inside designState through both the localStorage partialize and
   *  the Saqlash state blob. */
  skirting?: TrimState | null
  /** Ceiling cornice (galtel) — the moulding at the wall/ceiling junction.
   *  Same shape as `skirting`, but a plain absence means OFF: a cornice is
   *  something the user adds, not something every room already had. Only an
   *  explicit object puts one in the scene. */
  cornice?: TrimState | null
  /** The plaster layer set in the Suvoq stage (lib/plasterLayer, phone QA 2026-12 K11): the
   *  estimate prices the plaster at this thickness. Absent or null: none chosen. */
  plaster?: PlasterState | null
  /** The old finish stripped in the Demontaj stage (lib/demolition, 2026-12-06): the estimate lists
   *  the stripping and the debris. Absent or null: nothing stripped. */
  demolition?: DemolitionState | null
  /** The room's old finish as read from the scan or photos (lib/existingFinish, spec 2026-12-10):
   *  drawn where no new finish is picked. The estimate never reads it. */
  existingFinish?: ExistingFinish | null
  /** Scanned pieces with no catalog model of their size (spec 2026-12-19-scan-studio): plain boxes of the
   *  scanned size at the scanned spot. The owner's own: drawn, never priced or moved. */
  scanBoxes?: ScanBox[]
  /** Stripping the AI suggests in Demontaj (lib/demolitionSuggestions): never priced until the user
   *  ticks it, which copies it into `demolition`. */
  demolitionSuggestions?: DemolitionSuggestions | null
  /** Render-only: the old floor's colour, set by effectiveDesignState, never saved. */
  renderFloorColor?: string
  /** The floor screed ticked in the Pol stage (lib/demolition): the estimate lists the screed and its
   *  mix at this thickness. Absent or null: no screed. */
  screed?: ScreedState | null
  floorState?: FloorState
  ceilingState?: CeilingState
  /** The ceiling profile and the numbers behind it. Optional: rooms designed
   *  before the picker existed read as the undropped slab they were drawn as. */
  ceiling?: { design: CeilingDesignId; settings?: Partial<CeilingSettings> }
  /** Where this room is, in degrees — what the Qibla arrow is worked out from.
   *  Optional: a room never given one reads as Tashkent (sunPosition's
   *  DEFAULT_SITE). Rides in designState so it saves and restores with the
   *  rest of the room without a schema change. `label` is the preset city's
   *  name, absent for hand-typed coordinates. */
  location?: { latitude: number; longitude: number; label?: string }
  /** Compass bearing wall A's outward face points at, degrees clockwise from
   *  north (see sunPosition's `facing`). Absent reads as 0 — north — which is
   *  how every room drew before it could be set. Turns the sun and the Qibla
   *  arrow; the walls themselves never move. */
  facing?: number
  /** The ⋮ menu's Qibla switch: whether the floor arrow shows. Absent reads as
   *  off. Saved with the room so reopening it keeps the arrow (issue #183). */
  showQibla?: boolean
}

/** Resolve the effective WallCovering for a given wall (falls back to ALL). */
export function resolveWallCovering(
  coverings: DesignState['wallCoverings'],
  wallId?: string,
): WallCovering {
  return (wallId ? coverings[wallId] : undefined) ?? coverings.ALL
}

/** Resolve the effective WallPanelSettings for a given wall (falls back to ALL). */
export function resolveWallPanel(
  panels: DesignState['wallPanels'],
  wallId?: string,
): WallPanelSettings | undefined {
  if (!panels) return undefined
  return (wallId ? panels[wallId] : undefined) ?? panels.ALL
}

/** Resolve just the paint color (or baseColor for oboy) for a wall. */
export function resolveWallColor(
  coverings: DesignState['wallCoverings'],
  wallId?: string,
): string {
  const c = resolveWallCovering(coverings, wallId)
  if (c.kind === 'plaster') return PLASTER_BASE_COLOR
  return c.kind === 'paint' ? c.color : c.kind === 'texture' ? c.color : c.baseColor
}

// ─── Payload shape from API ───────────────────────────────────────────────────

/**
 * What `loadRoom` accepts: the room exactly as the API sends it, NOT the
 * store's own shape. Every distance here is in METRES and every opening
 * `position` is a 0..1 CENTRE fraction; `loadRoom` is what converts them to
 * the store's millimetres and left edges.
 *
 * The two shapes are structurally identical and differ only in units, so
 * TypeScript happily accepts a store `RoomGeometry` here — which is how a
 * hand-drawn room and a LiDAR scan each shipped a 1000× room before their
 * builders were made to hand over `RoomPayloadGeometry`. Anything building a
 * room in millimetres must divide on the way in; prefer annotating the value
 * as `RoomPayloadGeometry` at the point it is built, so the unit is stated
 * where the numbers are, not only where they are consumed.
 */
export interface RoomPayloadGeometry {
  walls: Array<{
    id: string
    /** Wall length in METRES. */
    length: number
    elements?: Array<{
      type: string
      /** Opening width in METRES. */
      width: number
      /** Opening height in METRES. */
      height: number
      /** Floor-to-sill distance in METRES. */
      sill_height?: number | null
      /** Opening CENTRE as a 0..1 fraction of the wall's length. */
      position?: number | null
      style_id?: string | null
      sashes?: number | null
      /** Door type, hinge jamb along the wall's position axis, and swing —
       *  see lib/doorKinds for how `hinge` becomes the store's left/right. */
      open_angle?: number | null
      door_kind?: string | null
      hinge?: string | null
      swing?: string | null
      /** A shop door or window picked for the opening, and its photo. */
      shop_material_id?: string | null
      shop_photo_url?: string | null
    }>
  }>
  /** Polygon corners as [x, z] in METRES, counter-clockwise. */
  vertices?: [number, number][]
  /** RoomPlan's floor outline, METRES, the frame of `vertices` (LiDAR scans only). */
  floor_polygon?: [number, number][] | null
}

export interface RoomPayload {
  id?: string
  apartment_id?: string | null
  name?: string
  room_type?: string | null
  /** Ceiling height in METRES. */
  ceiling_h?: number | null
  geometry?: RoomPayloadGeometry | null
  /** Wall/floor → real do'kon Material id links (see applySurface). Restored
   * on load so a room reopened on a different device/browser keeps its
   * paint/wallpaper/floor material pricing instead of starting blank. */
  surfaces?: Record<string, unknown> | null
}

/** What a plumbing point carries: the sewer, or cold or hot water. */
export type PlumbingKind = 'drain' | 'cold' | 'hot'

/**
 * A drain or water point on a wall (spec 2026-11-08). `positionMm` is the distance along the wall from
 * the corner where the walk round the room reaches it (lib/plumbingRuns `wallWalk`; in an A–D room
 * that runs against `roomModel`'s direction on walls C and D), `heightMm` from the floor (0 for
 * a floor trap). A point with `fixtureId` belongs to that placed fixture: it follows the fixture and
 * goes with it. One without was added by hand.
 */
export interface PlumbingPoint {
  id: string
  kind: PlumbingKind
  diameterMm?: 50 | 110 | 20
  wallId: string
  positionMm: number
  heightMm: number
  fixtureId?: string
  /** A towel rail's point: worked out from the rail, never saved or moved on its own. */
  railId?: string
  /** A washing machine's point: worked out from the machine, never saved (spec 2026-11-13). */
  washerId?: string
}

/** A washing machine standing against a wall (spec 2026-11-13): its centre, mm along the wall walk. */
export interface Washer {
  id: string
  wallId: string
  positionMm: number
  /** A dishwasher (2026-11-16) or a kitchen sink (2026-11-18); absent = a washing machine, as every machine saved before. */
  kind?: 'dishwasher' | 'kitchen_sink'
  /** A dishwasher's width, mm; absent = 600. */
  widthMm?: 600 | 450
  /** From the room's scan (spec 2026-12-09): the owner's own piece, not bought. */
  owned?: true
  scanIndex?: number
  /** Owned and to be taken out. */
  removed?: true
  /** Owned and swapped for this placed piece (washer id on a Washer). */
  replacedBy?: string
}

/** A heated towel rail on a wall (spec 2026-11-10): 500 × 800 mm; `positionMm` is its centre along the
 * wall walk, `heightMm` its bottom edge above the floor. */
export interface TowelRail {
  id: string
  wallId: string
  positionMm: number
  heightMm: number
  /** Heated by water (absent too, as every rail saved before 2026-11-14) or electric: no water points. */
  kind?: 'water' | 'electric'
  /** Width × height, mm (2026-11-15); absent = 500x800, as every rail saved before. */
  size?: TowelRailSize
}

export type TowelRailSize = '500x500' | '500x600' | '500x800' | '600x800' | '600x1000'
