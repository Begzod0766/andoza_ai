import type { CatalogPrices } from './bom'
import { BACK_THICKNESS, BAND_THICKNESS, BOARD_THICKNESS, FACADE_THICKNESS } from './model'
import { BOX_T } from './rules/drawers'
import type { ConstructionDefaults, FurnitureProject, Part, Warning } from './model'

const NUM = String.raw`(\d+(?:[.,]\d+)?)`
const MM = String.raw`\s*(?:мм|mm)`
const BY = String.raw`(?:${MM})?\s*[xхXХ×*]\s*`
const SHEET = new RegExp(NUM + BY + NUM + BY + NUM, 'i')
const FLAT = new RegExp(NUM + BY + NUM, 'gi')
const SLASH = new RegExp(NUM + String.raw`(?:${MM})?\s*/\s*` + NUM, 'gi')
const ALONE = new RegExp(NUM + MM + String.raw`(?!\p{L})`, 'giu')
const value = (v: string) => Number(v.replace(',', '.'))

const isSheet = (length: number, width: number) => width >= 300 && length <= 10000

/** The one length over `min` and up to `max` the name gives with its unit ("16 мм"); null when there is none, or more than one. */
function alone(name: string, min: number, max: number): number | null {
  const found = new Set([...name.matchAll(ALONE)].map((m) => value(m[1])).filter((v) => v > min && v <= max))
  return found.size === 1 ? [...found][0] : null
}

/** What a sheet's name says: "16x2070x2800", "2800Х2070Х3мм", "2750мм x 1830мм x 16мм", or "16 мм 2750x1830". */
function readSheet(name: string): { thickness: number | null; size: { length: number; width: number } | null } {
  const m = name.match(SHEET)
  const n = m ? m.slice(1, 4).map(value).sort((a, b) => a - b) : null
  if (n && n[0] < 50) return { thickness: n[0], size: isSheet(n[2], n[1]) ? { length: n[2], width: n[1] } : null }
  // two numbers are a sheet only when both are as long as a sheet's sides
  const flat = [...name.matchAll(FLAT)].map((p) => [value(p[1]), value(p[2])].sort((a, b) => a - b)).find(([w, l]) => w >= 1000 && isSheet(l, w))
  // no sheet is 2 mm or thinner: that is its coating, or a band named with it
  return { thickness: alone(name, 2, 49), size: flat ? { length: flat[1], width: flat[0] } : null }
}

/** A sheet's thickness from its catalogue name; null when the name gives none. */
export function sheetThickness(name: string): number | null {
  return readSheet(name).thickness
}

/** A sheet's length and width from its catalogue name; null when the name gives no believable size. */
export function sheetSize(name: string): { length: number; width: number } | null {
  return readSheet(name).size
}

/** An edge band's thickness from its catalogue name ("0.80x22 мм", "2x22", "0.8 мм 22 мм"); null when the name gives none. */
export function bandThickness(name: string): number | null {
  const pair = (re: RegExp) => [...name.matchAll(re)].map((m) => [value(m[1]), value(m[2])].sort((a, b) => a - b))
    .find(([t, width]) => t > 0 && t <= 5 && width >= 10 && width <= 100)?.[0]
  // "0,4/19" last: article numbers are written with a slash too
  return pair(FLAT) ?? alone(name, 0, 5) ?? pair(SLASH) ?? null
}

/** How thick the cabinets' board really is: what the chosen sheet's name says, or else the setting. */
export function boardThickness(d: ConstructionDefaults, catalog: CatalogPrices): number {
  const name = d.board.materialId ? catalog[d.board.materialId]?.name : undefined
  return (name ? sheetThickness(name) : null) ?? d.board.thickness
}

/** Drawer boxes are 16 mm: a chosen board of another thickness is not what they are cut from. */
export function ownBoxBoards(parts: Part[], settings: (cabinetId: string) => ConstructionDefaults, catalog: CatalogPrices): Part[] {
  return parts.map((p) => (p.materialId != null && (p.role === 'drawer_side' || p.role === 'drawer_end') && boardThickness(settings(p.cabinetId), catalog) !== BOX_T
    ? { ...p, materialId: null, chosenMaterialId: p.materialId } : p))
}

const KNOWN = { board: BOARD_THICKNESS, back: BACK_THICKNESS, facade: FACADE_THICKNESS } as const

/** The thickness to set when this sheet is chosen: the one its name gives, if the engine has it. */
export function thicknessOfSheet<K extends keyof typeof KNOWN>(kind: K, name: string): (typeof KNOWN)[K][number] | null {
  const t = sheetThickness(name)
  return (KNOWN[kind] as readonly number[]).find((v) => v === t) as (typeof KNOWN)[K][number] | undefined ?? null
}

/** The same for an edge band. */
export function thicknessOfBand(name: string): (typeof BAND_THICKNESS)[number] | null {
  const t = bandThickness(name)
  return BAND_THICKNESS.find((v) => v === t) ?? null
}

/** A chosen catalogue sheet or band whose thickness is not the one set for it: the parts
 *  are worked out for one and made from another. */
export function thicknessWarnings(p: FurnitureProject, catalog: CatalogPrices): Warning[] {
  const d = p.defaults
  // drawer bottoms and free HDF parts are cut from this sheet even with no back
  const usesHdf = d.back.kind !== 'none' || p.cabinets.some((c) => (c.drawers ?? 0) > 0) || (p.freeParts ?? []).some((f) => f.material === 'back')
  const { visible, hidden } = d.edge
  const checks: [string, string | null | undefined, number, (name: string) => number | null][] = [
    ['thickness_board', d.board.materialId, d.board.thickness, sheetThickness],
    ['thickness_back', usesHdf ? d.back.materialId : null, d.back.thickness, sheetThickness],
    ['thickness_facade', d.facade && d.facade.kind !== 'none' ? d.facade.materialId : null, d.facade?.thickness ?? 0, sheetThickness],
    // a band of 0 is switched off
    ['thickness_edge_visible', visible.thickness > 0 ? visible.materialId : null, visible.thickness, bandThickness],
    ['thickness_edge_hidden', hidden.thickness > 0 ? hidden.materialId : null, hidden.thickness, bandThickness],
  ]
  const warnings: Warning[] = []
  for (const [code, id, expected, read] of checks) {
    const name = id ? catalog[id]?.name : undefined
    const actual = name ? read(name) : null
    if (actual != null && actual !== expected) warnings.push({ code, params: { expected, actual } })
  }
  return warnings
}
