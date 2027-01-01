import type { CatalogPrices } from './bom'
import { boardThickness } from './materials'
import { innerDepth } from './rules/carcass'
import { BOX_BELOW_FRONT, BOX_T, boxEndLength, boxWidth, drawerCount, frontHeights, MIN_BOX_HEIGHT, slideLength } from './rules/drawers'
import { doorCount } from './rules/doors'
import { hingeHeights } from './rules/hinges'
import { workshopRules, type CabinetSettings } from './rules/workshop'
import { FACADE_THICKNESS } from './model'
import type { CabinetSpec, FurnitureProject, Part, Warning } from './model'

export const LIMITS = {
  width: [150, 1200],
  height: [300, 1000],
  depth: [250, 700],
  shelves: [0, 4],
  cabinets: 30,
  freeParts: 100,
  freePieces: 1000,
  /** A sheet's side: the same as SheetIn on the server. */
  sheet: [100, 10000],
  trim: [0, 50],
  kerf: [0, 10],
  gap: [0, 5],
} as const

/** Size and shelf limits per cabinet type. */
export const LIMITS_BY_TYPE = {
  base: { width: [150, 1200], height: [300, 1000], depth: [250, 700], shelves: [0, 4] },
  wall: { width: [150, 1200], height: [300, 1000], depth: [200, 400], shelves: [0, 4] },
  tall: { width: [150, 1200], height: [1200, 2400], depth: [300, 650], shelves: [0, 8] },
} as const

const outside = (v: number, [lo, hi]: readonly [number, number]) => !(v >= lo && v <= hi)
const finite = (v: unknown, min = 0) => typeof v === 'number' && Number.isFinite(v) && v >= min

/** Errors stop the calculation (a field is marked red); `resolve` gives each
 *  cabinet's construction settings, its overrides included. */
export function validateCabinets(
  p: FurnitureProject,
  resolve: (cabId: string) => CabinetSettings = () => p.defaults,
): { errors: Warning[] } {
  const errors: Warning[] = []
  if (p.cabinets.length > LIMITS.cabinets) errors.push({ code: 'too_many_cabinets', params: { max: LIMITS.cabinets } })
  const free = p.freeParts ?? []
  if (free.length > LIMITS.freeParts) errors.push({ code: 'too_many_free', params: { max: LIMITS.freeParts } })
  // every piece is nested on every keystroke: keep the total within reach
  const pieces = free.reduce((n, f) => n + (Number.isFinite(f.qty) ? f.qty : 0), 0)
  if (pieces > LIMITS.freePieces) errors.push({ code: 'free_pieces', params: { max: LIMITS.freePieces } })
  if (p.cabinets.length === 0 && free.length === 0) errors.push({ code: 'empty_project' })
  const whole = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi
  for (const f of free) {
    if (!whole(f.length, 10, 3000) || !whole(f.width, 10, 3000)) errors.push({ code: 'free_size', cabinetId: f.id, params: { min: 10, max: 3000 } })
    if (!whole(f.qty, 1, 100)) errors.push({ code: 'free_qty', cabinetId: f.id, params: { min: 1, max: 100 } })
    if (!f.name?.trim()) errors.push({ code: 'free_name', cabinetId: f.id })
  }
  const d0 = p.defaults
  const s = d0.sheet
  // each at its own field, with what it may be
  const setting = (code: string, v: number, [min, max]: readonly [number, number]) => {
    const ok = finite(v, min) && v <= max
    if (!ok) errors.push({ code, params: { min, max } })
    return ok
  }
  const trimOk = setting('trim_range', d0.trim, LIMITS.trim)
  setting('kerf_range', d0.kerf, LIMITS.kerf)
  const [sheetMin, sheetMax] = LIMITS.sheet
  if (!whole(s?.length, sheetMin, sheetMax) || !whole(s?.width, sheetMin, sheetMax) || (trimOk && Math.min(s.length, s.width) - 2 * d0.trim <= 0)) {
    errors.push({ code: 'sheet_size', params: { min: sheetMin, max: sheetMax } })
  }
  const f = d0.facade
  if (f) setting('gap_range', f.gap, LIMITS.gap)
  // what no field shows
  if ((f && !FACADE_THICKNESS.includes(f.thickness)) || ![d0.railDepth, d0.shelfSetback, d0.shelfGap, d0.backGap, d0.edgeAllowance, d0.edgeWaste, d0.sheetWaste].every(v => finite(v))) {
    errors.push({ code: 'settings_invalid' })
  }
  for (const c of p.cabinets) {
    const d = resolve(c.id)
    const t = d.board.thickness
    const lim = LIMITS_BY_TYPE[c.type ?? 'base'] ?? LIMITS_BY_TYPE.base
    const range = (code: string, v: number, [min, max]: readonly [number, number]) => {
      if (outside(v, [min, max])) errors.push({ code, cabinetId: c.id, params: { min, max } })
    }
    range('width_range', c.width, lim.width)
    range('height_range', c.height, lim.height)
    range('depth_range', c.depth, lim.depth)
    if (!Number.isInteger(c.shelves)) errors.push({ code: 'shelves_range', cabinetId: c.id, params: { min: lim.shelves[0], max: lim.shelves[1] } })
    else range('shelves_range', c.shelves, lim.shelves)
    const nDrawers = c.drawers ?? 0
    if (!Number.isInteger(nDrawers) || nDrawers < 0 || nDrawers > 4) {
      errors.push({ code: 'drawers_range', cabinetId: c.id, params: { min: 0, max: 4 } })
    } else if (nDrawers > 0) {
      if ((c.type ?? 'base') !== 'base') errors.push({ code: 'drawers_type', cabinetId: c.id })
      else {
        const Ls = slideLength(innerDepth(c, d))
        if (Ls == null) errors.push({ code: 'drawer_shallow', cabinetId: c.id, params: { min: 250 } })
        if (Math.min(...frontHeights(c, d, nDrawers)) - BOX_BELOW_FRONT < MIN_BOX_HEIGHT) errors.push({ code: 'drawer_low', cabinetId: c.id, params: { min: MIN_BOX_HEIGHT } })
      }
    }
    if (!(Number.isFinite(c.position?.x) && c.position.x >= 0)) errors.push({ code: 'position_range', cabinetId: c.id })
    // a saved "auto" may come back as null
    if (c.doors != null && ![0, 1, 2].includes(c.doors)) errors.push({ code: 'doors_range', cabinetId: c.id, params: { min: 0, max: 2 } })
    // the server stores whole millimetres
    for (const size of ['width', 'height', 'depth'] as const) {
      if (Number.isFinite(c[size]) && !Number.isInteger(c[size])) errors.push({ code: 'whole_mm', cabinetId: c.id, params: { size } })
    }
    if (c.width - 2 * t <= 0) errors.push({ code: 'inner_width', cabinetId: c.id })
    if (c.shelves > 0 && innerDepth(c, d) - d.shelfSetback <= 0) errors.push({ code: 'shelf_depth', cabinetId: c.id })
  }
  return { errors }
}

/** A single door wider than this pulls its hinges out; a drawer in a cabinet wider than this sags
 *  (by the first set of rules: since then the box itself is measured, see rules/workshop.ts). */
const WIDE_DOOR = 600
const WIDE_DRAWER = 900
/** The confirmat the drilling is for, mm. Through a box side one goes 34 mm into the end piece,
 *  from both ends on one line: their tips need 2 mm between them. A 40 mm one always fits. */
const CONFIRMAT_LENGTH = 50
const SHORT_CONFIRMAT = 40
const MIN_BOX_END = 2 * (CONFIRMAT_LENGTH - BOX_T) + 2
/** Wall cabinets hang from about this height, so a floor cabinet higher than it is in their row. */
const WALL_ROW = 1400

/** What each cabinet's own settings give to worry about; the calculation still stands. */
export function cabinetWarnings(cabinets: CabinetSpec[], settings: (cabId: string) => CabinetSettings, catalog: CatalogPrices = {}): Warning[] {
  const warnings: Warning[] = grooveWarnings(cabinets, settings)
  for (const c of cabinets) {
    const d = settings(c.id)
    const fronts = d.facade && d.facade.kind !== 'none'
    const drawers = drawerCount(c)
    if (drawers > 0) {
      const board = boardThickness(d, catalog)
      if (d.board.materialId != null && board !== BOX_T) {
        warnings.push({ code: 'drawer_board', cabinetId: c.id, params: { t: BOX_T, board } })
      }
      const end = boxEndLength(c, d)
      if (end < MIN_BOX_END) {
        warnings.push({ code: 'drawer_narrow', cabinetId: c.id, params: { length: end, screw: CONFIRMAT_LENGTH, short: SHORT_CONFIRMAT } })
      }
      const { wideBox } = workshopRules(d)
      const box = boxWidth(c, d)
      if (wideBox == null) {
        if (c.width > WIDE_DRAWER) warnings.push({ code: 'drawer_wide', cabinetId: c.id, params: { width: c.width, max: WIDE_DRAWER } })
      } else if (box > wideBox) {
        warnings.push({ code: 'drawer_bottom_wide', cabinetId: c.id, params: { width: box, max: wideBox } })
      }
    } else if (fronts && doorCount(c) > 0) {
      const width = Math.floor(c.width / doorCount(c) - d.facade.gap)
      if (width > WIDE_DOOR) warnings.push({ code: 'door_wide', cabinetId: c.id, params: { width, max: WIDE_DOOR } })
      if (!hingeHeights(c, d).fits) warnings.push({ code: 'hinge_shelf', cabinetId: c.id })
    }
  }
  return [...warnings, ...overlapWarnings(cabinets)]
}

/** A groove the HDF may not go into: said once for each width and sheet, not for every cabinet. */
function grooveWarnings(cabinets: CabinetSpec[], settings: (cabId: string) => CabinetSettings): Warning[] {
  const tight = new Map<string, Warning>()
  for (const c of cabinets) {
    const d = settings(c.id)
    const { groove, groovePlay } = workshopRules(d)
    const hdf = d.back.thickness
    if (d.back.kind === 'hdf_groove' && groove < hdf + groovePlay) {
      tight.set(`${groove}|${hdf}`, { code: 'groove_narrow', params: { groove, hdf, min: hdf + groovePlay } })
    }
  }
  return [...tight.values()]
}

/** Cabinets standing in one another: each is named once, with the first one it runs into. */
function overlapWarnings(cabinets: CabinetSpec[]): Warning[] {
  const meet = (a1: number, a2: number, b1: number, b2: number) => Math.min(a2, b2) - Math.max(a1, b1)
  const sameRow = (a: CabinetSpec, b: CabinetSpec) =>
    (a.type === 'wall') === (b.type === 'wall') || (a.type === 'wall' ? b : a).height > WALL_ROW
  const row = [...cabinets].sort((a, b) => a.position.x - b.position.x)
  const warnings: Warning[] = []
  row.forEach((c, i) => {
    for (const before of row.slice(0, i)) {
      const mm = meet(before.position.x, before.position.x + before.width, c.position.x, c.position.x + c.width)
      const z = (x: CabinetSpec) => x.position.z ?? 0
      if (mm > 0 && sameRow(before, c) && meet(z(before), z(before) + before.depth, z(c), z(c) + c.depth) > 0) {
        warnings.push({ code: 'overlap', cabinetId: c.id, params: { other: before.label, mm: Math.round(mm * 10) / 10 } })
        return
      }
    }
  })
  return warnings
}

/** Warnings about computed parts: the calculation still stands. */
export function partWarnings(parts: Part[]): Warning[] {
  const warnings: Warning[] = []
  // one warning per cabinet: the longest of its sagging shelves
  const seen = new Set<string>()
  const low = new Set<string>()
  for (const p of [...parts].sort((a, b) => b.finished.length - a.finished.length)) {
    // longest unsupported span a shelf of this thickness holds without sagging
    const span = p.thickness === 16 ? 800 : p.thickness === 18 ? 900 : null
    if (p.role === 'shelf' && span != null && p.finished.length > span && !seen.has(p.cabinetId)) {
      seen.add(p.cabinetId)
      warnings.push({ code: 'shelf_sag', cabinetId: p.cabinetId, params: { length: p.finished.length, t: p.thickness } })
    }
  }
  // the lowest box is raised off the cabinet's bottom, so it can be lower than a box should be
  for (const p of parts) {
    if (p.role === 'drawer_side' && p.finished.width < MIN_BOX_HEIGHT && !low.has(p.cabinetId)) {
      low.add(p.cabinetId)
      warnings.push({ code: 'drawer_box_low', cabinetId: p.cabinetId, params: { height: p.finished.width, min: MIN_BOX_HEIGHT } })
    }
  }
  return warnings
}
