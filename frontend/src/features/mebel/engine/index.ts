import { buildBom, EMPTY_PRICE_BOOK, HARDWARE_KEYS, hardwareCounts, type CatalogPrices, type HardwareCounts, type ListsToCome } from './bom'
import { edgeTotals, groupParts, layoutGroups } from './cutlist'
import { nestSheets } from './nest'
import { drillParts } from './holes'
import { resolveDefaults } from './rules/baseCabinet'
import { cabinetParts } from './rules'
import { doorParts, facadeOrderLines } from './rules/doors'
import { drawerCount, drawerFacadeOrder, drawerParts, drawerSlides, type SlidePairs } from './rules/drawers'
import { RULES, type CabinetSettings, type RulesNumber } from './rules/workshop'
import { freePartParts } from './rules/freeParts'
import { cabinetWarnings, partWarnings, validateCabinets } from './validate'
import { ownBoxBoards, sheetSize, thicknessWarnings } from './materials'
import { sawnParts } from './sawn'
import { DEFAULTS } from './model'
import type { ConstructionDefaults, CutGroup, FurnitureProject, NestResult, Part, PriceBook, Result, StockPiece, Warning } from './model'

export * from './model'
export { buildBom, EMPTY_PRICE_BOOK, HARDWARE_KEYS, hardwareCounts, type CatalogPrices, type ListsToCome } from './bom'
export { doorCount } from './rules/doors'
export { drawerCount } from './rules/drawers'
export { cutSize, round01 } from './edges'
export { edgeTotals, groupParts } from './cutlist'
export { bandThickness, sheetSize, sheetThickness, thicknessOfBand, thicknessOfSheet } from './materials'
export { edgeNames, faceName, startEnd, type EdgeCode, type EdgeName } from './sides'
export { nestSheets } from './nest'
export { producedOffcuts, usedStockIds } from './offcuts'
export { layoutToKeep } from './sawn'
export { baseCabinetParts, resolveDefaults } from './rules/baseCabinet'
export { LIMITS, LIMITS_BY_TYPE, partWarnings } from './validate'
export { cabinetParts } from './rules'
export { freePartParts } from './rules/freeParts'
export { GROOVE_WIDTHS, grooveFor, RULES, rulesOf, SLIDE_NARROWER, SLIDE_TYPES, slideNarrower, type RulesNumber } from './rules/workshop'

/** A project saved before a setting existed gets that setting's default; a cabinet
 *  saved before types existed is a base cabinet. */
export function normalizeProject(p: FurnitureProject): FurnitureProject {
  const d: Partial<ConstructionDefaults> = p.defaults
  return {
    ...p,
    // group by group: one setting missing inside a group must not leave it undefined, nor drop its neighbours
    defaults: {
      ...DEFAULTS,
      ...d,
      board: { ...DEFAULTS.board, ...d.board },
      back: { ...DEFAULTS.back, ...d.back },
      edge: {
        ...DEFAULTS.edge,
        ...d.edge,
        visible: { ...DEFAULTS.edge.visible, ...d.edge?.visible },
        hidden: { ...DEFAULTS.edge.hidden, ...d.edge?.hidden },
      },
      sheet: { ...DEFAULTS.sheet, ...d.sheet },
      slide: { ...DEFAULTS.slide, ...d.slide },
      facade: { ...DEFAULTS.facade!, ...d.facade },
    },
    cabinets: p.cabinets.map((c) => (c.type ? c : { ...c, type: 'base' })),
    freeParts: p.freeParts ?? [],
  }
}

/** The project's errors, each cabinet checked with its own overrides. */
export function validateProject(project: FurnitureProject, rules: RulesNumber = RULES) {
  const p = normalizeProject(project)
  const byId = new Map(p.cabinets.map(c => [c.id, resolveDefaults(p, c, rules)]))
  return validateCabinets(p, id => byId.get(id) ?? p.defaults)
}

const EMPTY: Omit<Result, 'errors'> = {
  parts: [], groups: [], edgeTotals: [], nesting: [], facadeOrder: [], bom: [], total: null, hasUnpriced: false, warnings: [],
}

/** Every cabinet's parts with their holes, from a normalised project. */
export function drilledParts(p: FurnitureProject, settings: (cabinetId: string) => CabinetSettings): Part[] {
  const parts = p.cabinets.flatMap((c) => {
    const d = settings(c.id)
    // A drawer cabinet has drawers where the shelves and the door would be.
    const drawers = drawerCount(c) > 0
    const box = cabinetParts(drawers ? { ...c, shelves: 0 } : c, d)
    return [...box, ...(drawers ? drawerParts : doorParts)(c, d, box.length)]
  })
  return drillParts(parts, p.cabinets, settings)
}

/**
 * Everything the page shows, from the project alone: parts with their 3D
 * placement, the grouped cut list, band metres, the sheet estimate and the
 * priced BOM. Pure: no I/O, the same input always gives the same result.
 * `rules`: the set the drawings follow (rulesOf), the newest unless said.
 * `prices`: null while the workshop's price book is not known; then nothing is priced, the catalogue's
 * prices alone are not the workshop's total.
 * `sawn`: the layout a cut job was sawn by (layoutToKeep), kept to as long as the parts are the ones in it.
 * `toCome`: the catalogue lists that are not here, by the lines they price (buildBom).
 */
export function computeProject(
  project: FurnitureProject, prices: PriceBook | null, catalog: CatalogPrices, stock: StockPiece[] = [], rules: RulesNumber = RULES,
  sawn: NestResult[] | null = null, toCome?: ListsToCome,
): Result {
  const p = normalizeProject(project)
  const byId = new Map<string, CabinetSettings>(p.cabinets.map(c => [c.id, resolveDefaults(p, c, rules)]))
  const settings = (id: string) => byId.get(id) ?? p.defaults
  const { errors } = validateCabinets(p, settings)
  if (errors.length > 0) return { ...EMPTY, errors }

  const facadeOrder = p.cabinets.flatMap((c) =>
    drawerCount(c) > 0 ? drawerFacadeOrder(c, settings(c.id)) : facadeOrderLines(c, settings(c.id)))
  const slides = p.cabinets.map((c) => drawerSlides(c, settings(c.id))).filter((s): s is SlidePairs => s != null)
  // free parts have no holes: they join after the drilling
  const own = [...ownBoxBoards(drilledParts(p, settings), settings, catalog), ...(p.freeParts ?? []).flatMap((f) => freePartParts(f, p.defaults))]
  const asSawn = sawn && sawnParts(own, sawn)
  const parts = asSawn ?? own
  const groups = groupParts(parts)
  const edges = edgeTotals(
    parts,
    (part, side) => (side.band === 'visible' ? settings(part.cabinetId).edge.visible : settings(part.cabinetId).edge.hidden),
    p.defaults,
  )
  // each board on the sheet its catalogue name gives, or else the size in the settings
  const sheetOf = (g: CutGroup) => {
    const name = g.materialId ? catalog[g.materialId]?.name : undefined
    return (name ? sheetSize(name) : null) ?? p.defaults.sheet
  }
  // a drawer box's board is not the chosen one only as far as the catalogue tells
  const unsure = new Set(parts.filter((x) => x.chosenMaterialId != null && !catalog[x.chosenMaterialId]).map((x) => `${x.material}|${x.thickness}`))
  const nesting = sawn && asSawn ? sawn : nestSheets(layoutGroups(parts), sheetOf, { kerf: p.defaults.kerf, trim: p.defaults.trim }, p.defaults.useOffcuts ? stock : [])
    .map((n): NestResult => ((n.materialId != null ? !catalog[n.materialId] : unsure.has(`${n.material}|${n.thickness}`)) ? { ...n, sheetGuessed: true } : n))
  const hardware = p.cabinets.reduce<HardwareCounts>((sum, c) => {
    const h = hardwareCounts(c, settings(c.id), parts.filter((x) => x.cabinetId === c.id))
    return Object.fromEntries(HARDWARE_KEYS.map((k) => [k, sum[k] + h[k]])) as HardwareCounts
  }, Object.fromEntries(HARDWARE_KEYS.map((k) => [k, 0])) as HardwareCounts)
  const bom = buildBom({ nesting, facadeOrder, slides, edges, hardware, prices: prices ?? EMPTY_PRICE_BOOK, catalog: prices ? catalog : {}, toCome })

  const warnings: Warning[] = [...thicknessWarnings(p, catalog), ...cabinetWarnings(p.cabinets, settings, catalog), ...partWarnings(parts)]
  const byPart = new Map(parts.map((x) => [x.id, x]))
  for (const n of nesting) {
    for (const id of n.unplaced) {
      const part = byPart.get(id)!
      warnings.push({ code: 'part_exceeds_sheet', cabinetId: part.cabinetId, params: { length: part.cut.length, width: part.cut.width } })
    }
  }
  if (prices && bom.hasUnpriced) warnings.push({ code: 'unpriced' })
  return { parts, groups, edgeTotals: edges, nesting, facadeOrder, bom: bom.lines, total: bom.total, hasUnpriced: bom.hasUnpriced, warnings, errors: [] }
}
