import type { CatalogPrices } from './bom'
import { BACK_THICKNESS, BAND_THICKNESS, BOARD_THICKNESS, FACADE_THICKNESS } from './model'
import type { FurnitureProject, Warning } from './model'

const NUM = String.raw`(\d+(?:[.,]\d+)?)`
const BY = String.raw`\s*[xхXХ×*]\s*`
const SHEET = new RegExp(NUM + BY + NUM + BY + NUM)
// "0.8x22" first; "0,4/19" only in a name without one, for article numbers are written with a slash too
const BANDS = [new RegExp(NUM + BY + NUM, 'g'), new RegExp(NUM + String.raw`\s*/\s*` + NUM, 'g')]
const value = (v: string) => Number(v.replace(',', '.'))

/** The three numbers of a size like "16x2070x2800" or "2800Х2070Х3мм", smallest first; null when the name has none. */
function sheetNumbers(name: string): number[] | null {
  const m = name.match(SHEET)
  if (!m) return null
  const n = m.slice(1, 4).map(value).sort((a, b) => a - b)
  return n[0] < 50 ? n : null
}

/** A sheet's thickness from its catalogue name; null when the name gives no size. */
export function sheetThickness(name: string): number | null {
  return sheetNumbers(name)?.[0] ?? null
}

/** A sheet's length and width from its catalogue name; null when the name gives no believable size. */
export function sheetSize(name: string): { length: number; width: number } | null {
  const n = sheetNumbers(name)
  return n && n[1] >= 300 && n[2] <= 10000 ? { length: n[2], width: n[1] } : null
}

/** An edge band's thickness from its catalogue name ("0.80x22 мм", "2x22"); null when the name gives none. */
export function bandThickness(name: string): number | null {
  for (const m of BANDS.flatMap((re) => [...name.matchAll(re)])) {
    const [t, width] = [value(m[1]), value(m[2])].sort((a, b) => a - b)
    if (t > 0 && t <= 5 && width >= 10 && width <= 100) return t
  }
  return null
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
