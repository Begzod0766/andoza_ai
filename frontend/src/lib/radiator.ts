import type { Radiator, RoomGeometry } from '@/store/types'
import { roomModel } from '@/lib/aiDesignLayout'
import { wallWalk } from '@/lib/plumbingRuns'
import { resolveElementPositions } from '@/lib/wallPositions'
import { computeFloorArea } from '@/store/utils/geometryHelpers'

/**
 * Heating radiators (part D, 2026-12-06). The studio keeps them in designState.radiators; the
 * estimate prices the same list (backend app/services/smeta.py valid_radiators, the same rule as
 * saneRadiators here): sections, one connection kit and one fitting per radiator.
 */

/** One section of a 500 mm bimetal radiator: width and overall height, mm. */
export const RADIATOR_SECTION_MM = 80
export const RADIATOR_H_MM = 570
/** The radiator's bottom stands this high off the floor, mm. */
export const RADIATOR_FLOOR_GAP_MM = 100
export const RADIATOR_MIN_SECTIONS = 1
export const RADIATOR_MAX_SECTIONS = 40
/** One section warms about this much floor (finish_work_norms.json radiator.m2_per_section). */
export const M2_PER_SECTION = 1.8
/** A radiator under a window is never suggested with fewer sections than this. */
const MIN_SUGGESTED = 3

export const radiatorWidthMm = (r: Pick<Radiator, 'sections'>) => r.sections * RADIATOR_SECTION_MM

/**
 * The model of one section the studio repeats along a radiator: «Old Radiator» by thethieme
 * (Sketchfab, CC BY 4.0, credited on /mualliflar through backend seed_data/cc_by_models
 * studio_assets), cut down to one section. One model of a whole radiator could not follow the
 * section count, so its section is repeated: the radiator is as wide as the estimate prices it.
 */
export const RADIATOR_SECTION_GLB = '/models/cc-by/radiator-section.glb'

/** Where each section's middle sits along the radiator, metres from its middle, one pitch apart. */
export function sectionOffsetsM(sections: number): number[] {
  const pitch = RADIATOR_SECTION_MM / 1000
  return Array.from({ length: Math.max(0, sections) }, (_, i) => (i - (sections - 1) / 2) * pitch)
}

/** What the studio needs of a shop radiator (2026-12-14): a steel panel's width, a sectional one's sections. */
export interface RadiatorProduct {
  sections?: number | null
  width_mm?: number | null
  height_mm?: number | null
  color_hex?: string | null
  /** aluminium / bimetal are sectional, steel is a panel (the seller form's RADIATOR_MATERIALS). */
  body_material?: string | null
}

/** A steel panel radiator's size as sold, mm: the studio draws a flat panel of it, not sections. */
export interface RadiatorPanel {
  widthMm: number
  heightMm: number
}

/** The default panel height when a shop panel has none (the common 500 mm type 22). */
export const PANEL_DEFAULT_H_MM = 500
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * A shop radiator's panel size (2026-12-15), or null for a sectional one. A panel is a steel body,
 * or any radiator sold by width without sections; its height is the seller's (200–1000 mm, as the
 * seller form allows), else PANEL_DEFAULT_H_MM.
 */
export function radiatorPanelOf(product: RadiatorProduct | null): RadiatorPanel | null {
  if (!product || !product.width_mm || product.width_mm <= 0) return null
  const steel = product.body_material === 'steel'
  if (!steel && product.sections) return null
  const h = product.height_mm && product.height_mm > 0 ? product.height_mm : PANEL_DEFAULT_H_MM
  return { widthMm: clamp(Math.round(product.width_mm), 300, 3000), heightMm: clamp(Math.round(h), 200, 1000) }
}

/** A designState panel that is safe to draw, else null (a stale or hand-edited value draws sections). */
export function sanePanel(raw: unknown): RadiatorPanel | null {
  if (!raw || typeof raw !== 'object') return null
  const { widthMm, heightMm } = raw as Partial<RadiatorPanel>
  if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm)) return null
  return { widthMm: clamp(widthMm as number, 300, 3000), heightMm: clamp(heightMm as number, 200, 1000) }
}

/** A shop radiator's colour, when it is a #RRGGBB one; null draws the model's own white. */
export function radiatorColorOf(product: RadiatorProduct | null): string | null {
  const c = product?.color_hex
  return c && /^#[0-9A-Fa-f]{6}$/.test(c) ? c : null
}

/**
 * The radiators once a shop radiator is picked (2026-12-14). A steel panel is as wide as it is sold:
 * each radiator takes the sections that make its width (one per RADIATOR_SECTION_MM). A sectional
 * radiator is priced per section, so the user's sections stay as they are.
 */
export function radiatorsForProduct(radiators: Radiator[], product: RadiatorProduct | null): Radiator[] {
  if (!product || product.sections || !product.width_mm) return radiators
  const sections = Math.min(RADIATOR_MAX_SECTIONS, Math.max(RADIATOR_MIN_SECTIONS, Math.round(product.width_mm / RADIATOR_SECTION_MM)))
  return radiators.map((r) => ({ ...r, sections }))
}

/** The sections a room of `areaM2` wants: one per M2_PER_SECTION m², at least three. */
export function roomSectionEstimate(areaM2: number): number {
  if (!Number.isFinite(areaM2) || areaM2 <= 0) return MIN_SUGGESTED
  return Math.max(MIN_SUGGESTED, Math.ceil(areaM2 / M2_PER_SECTION - 1e-9))
}

/** Limit a single radiator, not the whole room. */
export function suggestedSections(areaM2: number): number {
  return Math.min(RADIATOR_MAX_SECTIONS, roomSectionEstimate(areaM2))
}

/** The radiators the estimate prices: a string id, a wall the room has, a whole number of sections. */
export function saneRadiators(raw: unknown, geometry: RoomGeometry): Radiator[] {
  if (!Array.isArray(raw)) return []
  const walls = new Set(geometry.walls.map((w) => w.id))
  return raw.filter((r): r is Radiator =>
    !!r && typeof r === 'object'
    && typeof r.id === 'string' && r.id !== ''
    && typeof r.wallId === 'string' && walls.has(r.wallId)
    && Number.isFinite(r.positionMm)
    && Number.isInteger(r.sections) && r.sections >= RADIATOR_MIN_SECTIONS && r.sections <= RADIATOR_MAX_SECTIONS)
}

/** The centre of every window, as a position along the wall walk (mm), with its width. */
export function windowSpots(geometry: RoomGeometry): Array<{ wallId: string; positionMm: number; widthMm: number }> {
  const own = roomModel(geometry).walls
  const out: Array<{ wallId: string; positionMm: number; widthMm: number }> = []
  for (const walk of wallWalk(geometry)) {
    const wall = geometry.walls.find((w) => w.id === walk.id)
    const model = own.find((w) => w.id === walk.id)
    if (!wall || !model) continue
    const length = walk.lengthM * 1000
    const forward = walk.dirX * model.dirX + walk.dirZ * model.dirZ > 0
    for (const e of resolveElementPositions(wall.elements, wall.length)) {
      if (e.type !== 'deraza' || !(e.width > 0) || !Number.isFinite(e.position)) continue
      const centre = e.position + e.width / 2
      out.push({ wallId: wall.id, positionMm: Math.round(forward ? centre : length - centre), widthMm: e.width })
    }
  }
  return out
}

/**
 * The suggested radiators: one under each window, the room's sections shared between them (never
 * wider than the window), else one in the middle of the longest wall.
 */
export function autoRadiators(geometry: RoomGeometry, makeId: () => string): Radiator[] {
  const total = roomSectionEstimate(computeFloorArea(geometry) / 1e6)
  const spots = windowSpots(geometry)
  if (spots.length === 0) {
    const walk = wallWalk(geometry)
    if (walk.length === 0) return []
    const longest = walk.reduce((a, b) => (b.lengthM > a.lengthM ? b : a))
    const fit = Math.max(RADIATOR_MIN_SECTIONS, Math.floor((longest.lengthM * 1000 - 200) / RADIATOR_SECTION_MM))
    return [{ id: makeId(), wallId: longest.id, positionMm: Math.round((longest.lengthM * 1000) / 2), sections: Math.min(total, fit) }]
  }
  const base = Math.floor(total / spots.length)
  const extra = total % spots.length
  return spots.map((s, i) => {
    const wanted = Math.max(MIN_SUGGESTED, base + (i < extra ? 1 : 0))
    const fit = Math.max(MIN_SUGGESTED, Math.floor(s.widthMm / RADIATOR_SECTION_MM))
    return { id: makeId(), wallId: s.wallId, positionMm: s.positionMm, sections: Math.min(wanted, fit, RADIATOR_MAX_SECTIONS) }
  })
}

/** Where a radiator hangs: its centre, just off its wall, facing into the room (local +Z = inward). */
export function radiatorPose(
  r: Radiator, geometry: RoomGeometry, panel: RadiatorPanel | null = null,
): { x: number; y: number; z: number; rotY: number } | null {
  const w = wallWalk(geometry).find((x) => x.id === r.wallId)
  if (!w) return null
  const half = (panel ? panel.widthMm : radiatorWidthMm(r)) / 2000
  const heightMm = panel ? panel.heightMm : RADIATOR_H_MM
  const t = Math.min(Math.max(r.positionMm / 1000, half), Math.max(half, w.lengthM - half))
  const off = 0.06
  return {
    x: w.startX + w.dirX * t + w.nx * off,
    y: (RADIATOR_FLOOR_GAP_MM + heightMm / 2) / 1000,
    z: w.startZ + w.dirZ * t + w.nz * off,
    rotY: Math.atan2(w.nx, w.nz),
  }
}
