import type { CatalogPrices } from './bom'
import { BACK_THICKNESS, BAND_THICKNESS, BOARD_THICKNESS, FACADE_THICKNESS } from './model'
import { BOX_T } from './rules/drawers'
import type { ConstructionDefaults, FurnitureProject, Part, Warning } from './model'

const NUM = String.raw`(\d+(?:[.,]\d+)?)`
const MM = String.raw`\s*(?:мм|mm)`
const BY = String.raw`(?:${MM})?\s*[xхXХ×*]\s*`
const SHEET = new RegExp(NUM + BY + NUM + BY + NUM, 'i')
const FLAT = new RegExp(NUM + BY + NUM, 'gi')
const SLASH = new RegExp(NUM + String.raw`(?:${MM})?\s*/\s*` + NUM + `(?:${MM})?`, 'gi')
const ALONE = new RegExp(NUM + MM + String.raw`(?!\p{L})`, 'giu')
const JOINED = new RegExp(NUM + String.raw`(?:(?:${MM})?\s*(?:[/–-]|и|или|va|yoki)\s*` + NUM + ')+', 'gi')
const value = (v: string) => Number(v.replace(',', '.'))
const SIGN = new RegExp(NUM + BY + '$', 'i')
/** "P100/2", "ST9/2x22": the number belongs to an article's letters. The "х" of "22х0,4" is a sign, not a letter. */
function afterLetter(name: string, m: RegExpMatchArray): boolean {
  const before = name.slice(0, m.index)
  return /\p{L}$/u.test(before) && !SIGN.test(before)
}

const THICKEST_SHEET = 49
const isSheet = (length: number, width: number) => width >= 300 && length <= 10000

/** What a name gives as its thickness, and the matches it was read from. */
type Read = { t: number; from: RegExpMatchArray[] }

/** The one length over `min` and up to `max` the name gives with its unit ("16 мм"); null when there is none, or more than one. */
function alone(name: string, min: number, max: number): Read | null {
  const from = [...name.matchAll(ALONE)]
  const found = new Set(from.map((m) => value(m[1])).filter((v) => v > min && v <= max))
  return found.size === 1 ? { t: [...found][0], from } : null
}

const numbers = (m: RegExpMatchArray) => [...m[0].matchAll(new RegExp(NUM, 'g'))]
  .map((n) => ({ v: value(n[1]), at: m.index! + n.index!, end: m.index! + n.index! + n[0].length }))
const COUNT = String.raw`шт|штук[аи]?|dona|ta|л|лист(?:а|ов)?|list|varaq|рул|рулон(?:а|ов)?|rulon|уп|упак|упаков(?:ка|ки|ок)|пач|пач(?:ка|ки|ек)|pachka|цвет(?:а|ов)`
const GRADE = String.raw`сорт|sort|кат|категори[яи]|цвет`
const WORD_END = String.raw`(?![\p{L}\d])`
const COUNTED = new RegExp(String.raw`^\s*(?:${COUNT})${WORD_END}`, 'iu')
const GRADED = new RegExp(String.raw`^\s*(?:${GRADE})${WORD_END}`, 'iu')
const BAND = /кромк|kromk/i
/** After a number that measures or counts something else: "5,03 м2", "10 шт", "1 м", "20 листов", or a side in metres
 *  ("2,5х1,83"). Whole words: "16/18 матовый" is two thicknesses. */
const OTHER_UNIT = new RegExp(String.raw`^\s*(?:[xхXХ×*]\s*[0-6][.,]\d|(?:[мm][23²³]?|кв|см|cm|п\.?\s*м|пог|метр(?:а|ов)?|metr|кг|kg|nav|%|${COUNT}|${GRADE})${WORD_END})`, 'iu')
// what sheets and bands are made in; no sheet is 2 mm or thinner: that is its coating, or a band named with it
const isSheetMade = (v: number) => v > 2 && v <= THICKEST_SHEET && (v % 0.5 === 0 || v === 3.2)
const isBandMade = (v: number) => v > 0 && v <= 3

/** The thickness read, unless the name joins it to another one ("0,4/2 мм", "16-18 мм", "16 и 18 мм"): nobody can tell which it is. */
function onlyOne(name: string, read: Read | null, isMade: (v: number) => boolean): number | null {
  if (!read) return null
  const at = read.from.flatMap(numbers).filter((n) => n.v === read.t).map((n) => n.at)
  const two = [...name.matchAll(JOINED)].some((m) => {
    const joined = numbers(m).slice(afterLetter(name, m) ? 1 : 0)
    return joined.some((n) => at.includes(n.at)) && joined.some((n) => n.v !== read.t && isMade(n.v) && !OTHER_UNIT.test(name.slice(n.end)))
  })
  return two ? null : read.t
}

type Size = { length: number; width: number } | null

/** A thickness in millimetres. One in metres like the sides is "0,018": no sheet is 0.05 mm or thinner. */
const thick = (t: number) => (t <= THICKEST_SHEET / 1000 ? Math.round(t * 10000) / 10 : t)

/** Three numbers of a name as a sheet: 16x2070x2800 in mm, or 2,75х1,83х16 with the sides in metres. */
function readThree(three: string[]): { t: number; size: Size } | null {
  const [thinnest, width, length] = three.map(value).sort((a, b) => a - b), t = thick(thinnest)
  // a strip narrower than any board is thick ("16х40х2750") too, unless a side may be in metres ("16х2070х2,8")
  const strip = length >= 100 && t > 2 && Number.isInteger(t)
  if (t <= THICKEST_SHEET && (width > THICKEST_SHEET || strip)) return { t, size: isSheet(length, width) ? { length, width } : null }
  // metres are written with a fraction; a third number with one could be a side as well
  const metres = three.filter((v) => /[.,]/.test(v) && value(v) >= 0.9 && value(v) <= 6)
  const rest = three.filter((v) => !metres.includes(v)).map((v) => thick(value(v)))
  if (metres.length !== 2 || rest.length !== 1 || rest[0] <= 2 || rest[0] > THICKEST_SHEET) return null
  const [w, l] = metres.map((v) => Math.round(value(v) * 1000)).sort((a, b) => a - b)
  return { t: rest[0], size: { length: l, width: w } }
}

const X = String.raw`\s*[xхXХ×*]\s*`
/** Two sides with a space between the thousands: "2 440 × 1 220". Both, or it is the end of an article number: "ST9 2 440x1220". */
const SPACED = new RegExp(String.raw`(?<!\d)([1-5])\s(\d{3})(?:${MM})?${X}([1-5])\s(\d{3})(?!\d)`, 'gi')
/** Two or three numbers with a sign between them, each with its unit if it has one. "5,03 м2" is no length. */
const WITH_UNIT = NUM + String.raw`(?:\s*(мм|mm|м|m)(?=${X}\d|[^\p{L}\p{N}]|$))?`
const CHAIN = new RegExp(`${WITH_UNIT}(?:${X}${WITH_UNIT}){1,2}`, 'giu')

/** The sides of a sheet as most names write them, in whole millimetres: 2,44 × 1,22 м and 2 440 × 1 220 are 2440 x 1220. */
function inMillimetres(name: string): string {
  const whole = name.replace(SPACED, (all, a: string, b: string, c: string, d: string, at: number) =>
    afterLetter(name, Object.assign([all] as RegExpMatchArray, { index: at })) ? all : `${a}${b} x ${c}${d}`)
  return whole.replace(CHAIN, (all) => {
    const sides = [...all.matchAll(new RegExp(WITH_UNIT, 'giu'))].map(([, v, unit]) => ({ v, unit: unit?.toLowerCase() }))
    const inMetres = (unit: string | undefined) => unit === 'м' || unit === 'm'
    if (!sides.some((s) => inMetres(s.unit))) return all
    // the unit may stand after the last side only; a whole number without one is the thickness
    const metres = sides.filter(({ v, unit }) => (inMetres(unit) || (!unit && /[.,]/.test(v))) && value(v) >= 0.9 && value(v) <= 6)
    if (metres.length > 2) return all // which of the three is the thickness cannot be told
    return sides.map((s) => (metres.includes(s) ? String(Math.round(value(s.v) * 1000)) : s.v + (s.unit ?? ''))).join(' x ')
  })
}

/** What a sheet's name says, its sides in millimetres or, if that gives no size, as inMillimetres has them. */
function readSheet(name: string): { thickness: number | null; size: Size } {
  const read = readMillimetres(name)
  if (read.size) return read
  const again = readMillimetres(inMillimetres(name))
  return again.size ? again : read
}

/** The thickness `t` read from three numbers; but the last of them may be a whole 1 or 2 without a unit, which no board
 *  is, or, when the name says another thickness, how many there are ("18 мм 2440х1220х10 шт") or the grade ("x 3 сорт"). */
function thicknessOfThree(name: string, m: RegExpMatchArray, t: number): number | null {
  const end = m.index! + m[0].length, after = name.slice(end)
  const read = onlyOne(name, { t, from: [m] }, isSheetMade)
  if (value(m[3]) !== t) return read
  const board = name.slice(0, end) + after.split(BAND)[0] // a band named with it has a width in millimetres
  const other = onlyOne(name, alone(board, 2, THICKEST_SHEET), isSheetMade)
  if (/^[012]$/.test(m[3]) && !/^\s*(?:мм|mm)/i.test(after)) return other
  const isCount = COUNTED.test(after) || (/^\d$/.test(m[3]) && GRADED.test(after))
  const saysOther = [...board.matchAll(ALONE)].map((a) => value(a[1])).some((v) => v > 2 && v <= THICKEST_SHEET && v !== t)
  return isCount && saysOther ? other : read
}

/** "16x2070x2800", "2800Х2070Х3мм", "2750мм x 1830мм x 16мм", or "16 мм 2750x1830"; also 2,75х1,83х16. */
function readMillimetres(name: string): { thickness: number | null; size: Size } {
  const m = name.match(SHEET)
  const three = m && readThree(m.slice(1, 4))
  if (three) return { thickness: thicknessOfThree(name, m, three.t), size: three.size }
  // two numbers are a sheet only when both are as long as a sheet's sides
  const flat = [...name.matchAll(FLAT)].map((p) => [value(p[1]), value(p[2])].sort((a, b) => a - b)).find(([w, l]) => w >= 1000 && isSheet(l, w))
  return { thickness: onlyOne(name, alone(name, 2, THICKEST_SHEET), isSheetMade), size: flat ? { length: flat[1], width: flat[0] } : null }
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
  const pair = (found: RegExpMatchArray[], thickest: number, narrowest: number, widest: number): Read | null => {
    for (const m of found) {
      const [t, width] = [value(m[1]), value(m[2])].sort((a, b) => a - b)
      if (t > 0 && t <= thickest && width >= narrowest && width <= widest) return { t, from: [m] }
    }
    return null
  }
  // "0,4/19" last: article numbers are written with a slash too ("15/1", "P100/2"). A fraction or a unit makes it a
  // size; without either, only a width bands are made in does
  const slash = [...name.matchAll(SLASH)].filter((m) => !afterLetter(name, m))
  const read = pair([...name.matchAll(FLAT)], 5, 10, 100) ?? alone(name, 0, 5)
    ?? pair(slash.filter((m) => /[.,]|мм|mm/i.test(m[0])), 3, 10, 100) ?? pair(slash, 3, 16, 65)
  return onlyOne(name, read, isBandMade)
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
