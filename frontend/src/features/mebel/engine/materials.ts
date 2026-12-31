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
const JOINED = new RegExp(NUM + String.raw`(?:(?:${MM})?\s*(?:[/–-]|и|или|va|yoki)\s*` + NUM + ')+', 'gi')
const value = (v: string) => Number(v.replace(',', '.'))
const SIGN = new RegExp(NUM + BY + '$', 'i')
/** "P100/2", "ST9/2x22": the number belongs to an article's letters. The "х" of "22х0,4" is a sign, not a letter. */
function afterLetter(name: string, m: RegExpMatchArray): boolean {
  const before = name.slice(0, m.index)
  return /\p{L}$/u.test(before) && !SIGN.test(before)
}

const isSheet = (length: number, width: number) => width >= 300 && length <= 10000

/** The one length over `min` and up to `max` the name gives with its unit ("16 мм"); null when there is none, or more than one. */
function alone(name: string, min: number, max: number): number | null {
  const found = new Set([...name.matchAll(ALONE)].map((m) => value(m[1])).filter((v) => v > min && v <= max))
  return found.size === 1 ? [...found][0] : null
}

/** The thickness read, unless the name joins it to another one ("0,4/2 мм", "16-18 мм", "16 и 18 мм"): nobody can tell which it is. */
function onlyOne(name: string, t: number | null, min: number, max: number): number | null {
  const two = [...name.matchAll(JOINED)].some((m) => {
    const joined = [...m[0].matchAll(new RegExp(NUM, 'g'))].map((n) => value(n[1])).slice(afterLetter(name, m) ? 1 : 0)
    return joined.includes(t ?? NaN) && joined.some((v) => v !== t && v > min && v <= max)
  })
  return two ? null : t
}

type SheetName = { thickness: number | null; size: { length: number; width: number } | null }
const THICKEST_SHEET = 49

/** Three numbers of a name as a sheet: 16x2070x2800 in mm, or 2,75х1,83х16 with the sides in metres. */
function readThree(three: string[]): SheetName | null {
  const [t, width, length] = three.map(value).sort((a, b) => a - b)
  if (t <= THICKEST_SHEET && width >= 100) return { thickness: t, size: isSheet(length, width) ? { length, width } : null }
  // metres are written with a fraction; a third number with one could be a side as well
  const metres = three.filter((v) => /[.,]/.test(v) && value(v) >= 0.9 && value(v) <= 6)
  const rest = three.filter((v) => !metres.includes(v)).map(value)
  if (metres.length !== 2 || rest.length !== 1 || rest[0] <= 2 || rest[0] > THICKEST_SHEET) return null
  const [w, l] = metres.map((v) => Math.round(value(v) * 1000)).sort((a, b) => a - b)
  return { thickness: rest[0], size: { length: l, width: w } }
}

/** What a sheet's name says: "16x2070x2800", "2800Х2070Х3мм", "2750мм x 1830мм x 16мм", or "16 мм 2750x1830". */
function readSheet(name: string): SheetName {
  const m = name.match(SHEET)
  const three = m && readThree(m.slice(1, 4))
  // no sheet is 2 mm or thinner: that is its coating, or a band named with it
  if (three) return { ...three, thickness: onlyOne(name, three.thickness, 2, THICKEST_SHEET) }
  // two numbers are a sheet only when both are as long as a sheet's sides
  const flat = [...name.matchAll(FLAT)].map((p) => [value(p[1]), value(p[2])].sort((a, b) => a - b)).find(([w, l]) => w >= 1000 && isSheet(l, w))
  return { thickness: onlyOne(name, alone(name, 2, THICKEST_SHEET), 2, THICKEST_SHEET), size: flat ? { length: flat[1], width: flat[0] } : null }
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
  const pair = (found: RegExpMatchArray[], thickest: number, narrowest: number, widest: number) =>
    found.map((m) => [value(m[1]), value(m[2])].sort((a, b) => a - b))
      .find(([t, width]) => t > 0 && t <= thickest && width >= narrowest && width <= widest)?.[0]
  // "0,4/19" last, and only with a width bands are made in: article numbers are written with a slash too ("15/1", "P100/2")
  const slash = [...name.matchAll(SLASH)].filter((m) => !afterLetter(name, m))
  return onlyOne(name, pair([...name.matchAll(FLAT)], 5, 10, 100) ?? alone(name, 0, 5) ?? pair(slash, 3, 16, 65) ?? null, 0, 5)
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
