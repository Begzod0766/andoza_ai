/**
 * The furniture project model (spec: docs/superpowers/specs/2026-10-29-mebel-ishlab-chiqarish-design.md).
 *
 * Only `FurnitureProject` is stored. Everything else is what `computeProject`
 * derives from it, so the 3D view, the cut list and the price can never drift
 * apart. Lengths typed in are whole millimetres; an edge band (0.4, 0.8) and an
 * HDF sheet (2.5) may be fractional, and so may the sizes worked out from them.
 */

/** The thicknesses the engine works with, mm. A band of 0 is no band. */
export const BOARD_THICKNESS = [16, 18] as const
export const BACK_THICKNESS = [2.5, 3, 4] as const
export const FACADE_THICKNESS = [16, 18, 19] as const
export const BAND_THICKNESS = [0, 0.4, 0.8, 1, 2] as const

/** Drawer slides: ball-bearing ones by their height, roller ones by how far their screws lie above
 *  the drawer's underside (11: Hettich; 15: FGV, Blum). */
export type SlideType = 'ball45' | 'ball35' | 'roller11' | 'roller15'

export interface EdgeBandRef {
  materialId: string | null
  thickness: (typeof BAND_THICKNESS)[number]
  width: 19 | 22 | 28
}

export interface ConstructionDefaults {
  board: { materialId: string | null; thickness: (typeof BOARD_THICKNESS)[number] }
  back: {
    kind: 'hdf_nailed' | 'hdf_groove' | 'none'
    materialId?: string | null
    thickness: (typeof BACK_THICKNESS)[number]
    /** How deep the back sits in its groove, and how far the groove is from the rear edge. */
    grooveDepth: number
    grooveOffset: number
    /** The groove's width; 0 or missing: by the HDF. */
    grooveWidth?: number
  }
  bottomJoint: 'between_sides' | 'under_sides'
  /** `premilled`: the edgebander mills the edge first, so the band is not taken off the cut size. */
  edge: { visible: EdgeBandRef; hidden: EdgeBandRef; premilled: boolean }
  /** The sheet a board is cut from when its catalogue name gives no size. */
  sheet: { length: number; width: number }
  railDepth: number
  shelfSetback: number
  /** Clearance on each side of a shelf. */
  shelfGap: number
  /** Clearance on each side of the back panel. */
  backGap: number
  /** Band added to each banded edge: it overhangs both ends and is trimmed off. */
  edgeAllowance: number
  edgeWaste: number
  /** Kept for projects saved before nesting; no longer used. */
  sheetWaste: number
  /** Saw kerf between parts, mm. */
  kerf: number
  /** Factory edge cut off each side of a sheet, mm. */
  trim: number
  /** Fill pieces from the workshop's offcut store before whole sheets. Old projects: off. */
  useOffcuts?: boolean
  /** `narrower`: how much narrower than the cabinet's inside a drawer box is, both sides together. */
  slide: { type: SlideType; narrower: number }
  /** Which way the grain runs on LDSP drawer fronts; `vertical`: as on the doors. */
  drawerGrain: 'vertical' | 'horizontal'
  /** Doors: LDSP cut in the workshop, MDF ordered from a facade shop, or none. */
  facade: { kind: 'ldsp' | 'mdf' | 'none'; materialId: string | null; thickness: (typeof FACADE_THICKNESS)[number]; gap: number }
}

export interface CabinetSpec {
  id: string
  type: 'base' | 'wall' | 'tall'
  label: string
  /** Outer size, mm. */
  width: number
  height: number
  depth: number
  shelves: number
  /** Doors on the front; unset: two above 600 mm wide, else one. */
  doors?: 0 | 1 | 2
  /** The side a single door hangs on, seen from the front; unset: left. */
  hinge?: 'left' | 'right'
  /** Drawers on a base cabinet (0–4); with drawers it has no door and no shelf. */
  drawers?: 0 | 1 | 2 | 3 | 4
  overrides?: Partial<ConstructionDefaults>
  position: { x: number; z: number }
}

/** A band on one side of a free part: the project's visible or hidden band, or none. */
export type Band = 'visible' | 'hidden' | null

/** A part entered by hand, belonging to no cabinet (a worktop, a plinth strip, a loose panel). */
export interface FreePartSpec {
  id: string
  /** "D1", "D2"…, numbered like cabinets. */
  label: string
  name: string
  /** Finished size, whole mm. */
  length: number
  width: number
  qty: number
  /** LDSP at the board thickness, HDF, or the door LDSP. */
  material: 'board' | 'back' | 'facade'
  grain: 'length' | 'none'
  edges: { L1: Band; L2: Band; W1: Band; W2: Band }
}

export interface FurnitureProject {
  schemaVersion: 1
  name: string
  defaults: ConstructionDefaults
  cabinets: CabinetSpec[]
  /** Saved before free parts existed: none. */
  freeParts?: FreePartSpec[]
}

/** null: this side is not banded. */
export type EdgeSide = { band: 'visible' | 'hidden'; thickness: number } | null

export type PartRole = 'side_left' | 'side_right' | 'bottom' | 'top' | 'rail_front' | 'rail_back' | 'shelf' | 'back' | 'door' | 'drawer_front' | 'drawer_front_vertical' | 'drawer_side' | 'drawer_end' | 'drawer_bottom' | 'free'

/** A hole on a part, mm on its finished size: `u` along its length, `v` along its width
 *  (on an end edge, `u` along the edge from the front and `v` across the thickness).
 *  Face A is the inner (sides, doors) or upper (panels) face. W1/W2 are the end edges, the
 *  same ends the bands name (sides.ts). `depth` 0 goes right through. */
export interface Hole {
  kind: 'confirmat' | 'confirmat_edge' | 'shelf_pin' | 'hinge_cup' | 'hinge_plate' | 'slide'
  face: 'A' | 'B' | 'W1' | 'W2'
  u: number
  v: number
  diameter: number
  depth: number
}

/** A groove (paz) for the HDF back, sawn along the whole length of the part: `fromBack` from
 *  the rear edge (L2) to the groove, then `width` across and `depth` into face A or B, mm. */
export interface Groove {
  face: 'A' | 'B'
  fromBack: number
  width: number
  depth: number
}

export interface Part {
  id: string
  cabinetId: string
  role: PartRole
  material: 'board' | 'back' | 'facade'
  materialId: string | null
  /** The board chosen in the settings, on a drawer box part that cannot be cut from it. */
  chosenMaterialId?: string
  thickness: number
  /** Size in the assembled cabinet, band included. */
  finished: { length: number; width: number }
  /** Size the saw cuts. */
  cut: { length: number; width: number }
  grain: 'length' | 'width' | 'none'
  /** L1/L2 run along the length, W1/W2 are the ends; which edge each is: sides.ts. */
  edges: { L1: EdgeSide; L2: EdgeSide; W1: EdgeSide; W2: EdgeSide }
  qty: number
  /** A free part's own name; cabinet parts are named by their role. */
  name?: string
  /** Centre and size of the part in the room, mm: x = width, y = height, z = depth (front is +z). */
  placement: { x: number; y: number; z: number; sx: number; sy: number; sz: number }
  holes?: Hole[]
  /** Only on the parts a grooved back sits in. */
  grooves?: Groove[]
  /** Only on a drawer box side: where its half of the slide is screwed on, along the whole outer face,
   *  mm from the lower edge (L2). A line, not holes: the slide's own holes are the template. */
  slideLine?: number
}

export interface CutGroup {
  key: string
  /** The first part's role; `roles` lists every role cut on this line. */
  role: PartRole
  roles: PartRole[]
  material: 'board' | 'back' | 'facade'
  materialId: string | null
  thickness: number
  cut: { length: number; width: number }
  finished: { length: number; width: number }
  grain: Part['grain']
  edges: Part['edges']
  qty: number
  partIds: string[]
  /** The distinct names of the free parts on this line. */
  names: string[]
}

export interface EdgeTotal {
  bandKey: string
  band: 'visible' | 'hidden'
  thickness: number
  width: number
  materialId: string | null
  meters: number
  metersWithWaste: number
}


/** A part's place on a sheet, mm from the sheet's corner; `length` runs along the sheet's length. */
export interface NestPlacement { partId: string; x: number; y: number; length: number; width: number; rotated: boolean }
/** One saw cut, numbered in the order it is made. `along` runs with the sheet's length,
 *  `across` with its width; `offset` is the fence setting: the distance from the edge of
 *  the piece being cut to the cut. */
export interface NestCut {
  x1: number; y1: number; x2: number; y2: number; order: number
  direction: 'along' | 'across'; offset: number
}
export interface NestRect { x: number; y: number; length: number; width: number }
/** A piece from the offcut store: a sawn rectangle of one board. */
export interface StockPiece {
  id: string
  material: 'board' | 'back' | 'facade'
  materialId: string | null
  thickness: number
  length: number
  width: number
}
/** One bin of the layout: a whole sheet, or a stock piece (`stockId`, no trim). `size` is the bin's. */
export interface NestedSheet {
  placements: NestPlacement[]; cuts: NestCut[]; offcuts: NestRect[]; utilization: number
  size: { length: number; width: number }
  stockId?: string
}
/** The cutting layout of one board (material + materialId + thickness), on its own sheet size. */
export interface NestResult {
  material: 'board' | 'back' | 'facade'
  materialId: string | null
  thickness: number
  sheet: { length: number; width: number }
  /** The chosen material is not in the catalogue (not loaded yet, or gone from it): its real
   *  sheet is not known, and `sheet` is the size in the settings. */
  sheetGuessed?: true
  sheets: NestedSheet[]
  utilization: number
  /** Parts that fit no sheet. */
  unplaced: string[]
  /** Offcuts of this material left in the store only for their thickness: each would have held a
   *  part that is cut from a whole sheet here. */
  otherThickness?: { count: number; thicknesses: number[] }
  /** On a layout kept from "Kesildi": the trim it was sawn with. Any other's is the project's. */
  trim?: number
}

export interface BomLine {
  kind: 'board' | 'back' | 'facade' | 'edge' | 'hardware' | 'service'
  materialId: string | null
  label: string
  qty: number
  unit: 'sheet' | 'm' | 'dona' | 'm2' | 'percent'
  /** null: no price known — shown as "unpriced", never counted as zero. */
  unitPrice: number | null
  total: number | null
}

export interface PriceBook {
  /** materialId → the workshop's own price; wins over the catalogue's. */
  materials: Record<string, number>
  cutPerSheet: number | null
  /** By band thickness; a price book saved before 0.8 mm bands has no key for them. */
  bandingPerMeter: { '0.4': number | null; '0.8'?: number | null; '1': number | null; '2': number | null }
  hardware: {
    leg: number | null; confirmat: number | null; shelfPin: number | null; nail: number | null
    hinge: number | null; handle: number | null; hanger: number | null
    /** One pair of slides, whatever their type and length. */
    slide?: number | null
  }
  markupPercent: number
  /** The workshop's sheet prices, used when no catalogue material is chosen (or it has no price).
   *  LDSP doors are cut from the LDSP sheets. */
  sheets?: { board16: number | null; board18: number | null; back: number | null; mdfM2: number | null }
  /** The band itself per metre, by thickness, used like `sheets`; `bandingPerMeter` is the work of putting
   *  it on. A price book saved before it existed has none. */
  bandPerMeter?: { '0.4': number | null; '0.8': number | null; '1': number | null; '2': number | null }
}

export interface Warning {
  code: string
  cabinetId?: string
  params?: Record<string, number | string>
}

/** MDF fronts to order from a facade shop: equal ones of a cabinet on one line. */
export interface FacadeOrderLine {
  id: string
  cabinetId: string
  length: number
  width: number
  qty: number
  materialId: string | null
  /** Where the hinge cups go; a drawer front has none. */
  hinges?: {
    /** Each cup's centre from the door's lower edge, mm; the same on every door of the line. */
    heights: number[]
    /** The hinged edge of each door, seen from the front, left door first. */
    sides: ('left' | 'right')[]
  }
}

export interface Result {
  parts: Part[]
  groups: CutGroup[]
  edgeTotals: EdgeTotal[]
  nesting: NestResult[]
  /** MDF doors to order from a facade shop. */
  facadeOrder: FacadeOrderLine[]
  bom: BomLine[]
  total: number | null
  hasUnpriced: boolean
  warnings: Warning[]
  errors: Warning[]
}

/** What a project saved without a setting gets: these must stay as they were when it was saved.
 *  A new project's own values are in `newProject`. */
export const DEFAULTS: ConstructionDefaults = {
  board: { materialId: null, thickness: 18 },
  back: { kind: 'hdf_nailed', materialId: null, thickness: 4, grooveDepth: 8, grooveOffset: 16, grooveWidth: 0 },
  bottomJoint: 'between_sides',
  edge: {
    visible: { materialId: null, thickness: 2, width: 22 },
    hidden: { materialId: null, thickness: 0.4, width: 19 },
    premilled: false,
  },
  sheet: { length: 2800, width: 2070 },
  railDepth: 100,
  shelfSetback: 20,
  shelfGap: 1,
  backGap: 1,
  edgeAllowance: 50,
  edgeWaste: 0.1,
  sheetWaste: 0.15,
  kerf: 4,
  trim: 10,
  slide: { type: 'ball45', narrower: 26 },
  // as drawer fronts were cut before there was a choice; a new project's run with the doors
  drawerGrain: 'horizontal',
  // A project saved before doors existed has none; a new one gets LDSP doors (newProject).
  facade: { kind: 'none', materialId: null, thickness: 18, gap: 2 },
}

/** Each type's usual size: a base cabinet under the worktop, a wall one above it, a tall one (penal). */
const NEW_SIZE: Record<CabinetSpec['type'], Pick<CabinetSpec, 'width' | 'height' | 'depth' | 'shelves'>> = {
  base: { width: 600, height: 720, depth: 560, shelves: 1 },
  wall: { width: 600, height: 720, depth: 300, shelves: 1 },
  tall: { width: 600, height: 2100, depth: 560, shelves: 4 },
}

export function newCabinet(label: string, x: number, type: CabinetSpec['type'] = 'base'): CabinetSpec {
  return { id: crypto.randomUUID(), type, label, ...NEW_SIZE[type], position: { x, z: 0 } }
}

export function newFreePart(label: string): FreePartSpec {
  return {
    id: crypto.randomUUID(), label, name: label, length: 600, width: 400, qty: 1,
    material: 'board', grain: 'length', edges: { L1: null, L2: null, W1: null, W2: null },
  }
}

export function newProject(name: string): FurnitureProject {
  const defaults = structuredClone(DEFAULTS)
  return {
    schemaVersion: 1,
    name,
    // the shops sell 3 mm HDF
    defaults: {
      ...defaults, back: { ...defaults.back, thickness: 3 }, drawerGrain: 'vertical',
      facade: { kind: 'ldsp', materialId: null, thickness: 18, gap: 2 },
    },
    cabinets: [newCabinet('M1', 0)],
  }
}
