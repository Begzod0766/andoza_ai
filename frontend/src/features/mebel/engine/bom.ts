import { doorCount } from './rules/doors'
import { drawerCount, type SlidePairs } from './rules/drawers'
import { hingesPerDoor } from './rules/hinges'
import type { BomLine, CabinetSpec, ConstructionDefaults, EdgeTotal, FacadeOrderLine, NestResult, Part, PriceBook } from './model'

/** materialId → the shop catalogue's price for it. */
export type CatalogPrices = Record<string, { name: string; price: number }>
/** The lines whose material is chosen from a catalogue list that is not here (on its way, or it failed). */
export type ListsToCome = ReadonlySet<BomLine['kind']>

export type HardwareCounts = { leg: number; confirmat: number; shelfPin: number; nail: number; hinge: number; handle: number; hanger: number }
export const HARDWARE_KEYS = ['leg', 'confirmat', 'shelfPin', 'nail', 'hinge', 'handle', 'hanger'] as const

export const EMPTY_PRICE_BOOK: PriceBook = {
  materials: {},
  cutPerSheet: null,
  bandingPerMeter: { '0.4': null, '0.8': null, '1': null, '2': null },
  hardware: { leg: null, confirmat: null, shelfPin: null, nail: null, hinge: null, handle: null, hanger: null },
  markupPercent: 0,
  sheets: { board16: null, board18: null, back: null, mdfM2: null },
  bandPerMeter: { '0.4': null, '0.8': null, '1': null, '2': null },
}

const nails = (length: number, width: number) => Math.ceil((2 * (length + width)) / 100)

/** One cabinet's hardware. `parts` are its drilled parts: the confirmats are counted from
 *  their holes, so the list to buy and the drilling map always agree. */
export function hardwareCounts(
  cab: Pick<CabinetSpec, 'width' | 'height' | 'shelves' | 'doors'> & { type?: CabinetSpec['type'] },
  d: ConstructionDefaults,
  parts: Part[],
): HardwareCounts {
  const type = cab.type ?? 'base'
  const drawers = drawerCount({ type, drawers: (cab as CabinetSpec).drawers })
  const doors = drawers > 0 ? 0 : d.facade && d.facade.kind !== 'none' ? doorCount(cab) : 0
  return {
    // a wall cabinet hangs; the others stand on legs
    leg: type === 'wall' ? 0 : cab.width > 800 ? 6 : 4,
    // each confirmat goes through one hole in a side, a bottom or a drawer box side
    confirmat: parts.reduce((n, p) => n + (p.holes ?? []).filter((h) => h.kind === 'confirmat').length, 0),
    hinge: doors * hingesPerDoor(cab.height),
    handle: doors + (d.facade && d.facade.kind !== 'none' ? drawers : 0),
    hanger: type === 'wall' ? 2 : 0,
    shelfPin: drawers > 0 ? 0 : 4 * cab.shelves,
    // one every 100 mm round a nailed back (a grooved one sits in its grooves) and round each drawer's HDF bottom
    nail: (d.back.kind === 'hdf_nailed' ? nails(cab.width, cab.height) : 0)
      + parts.filter((p) => p.role === 'drawer_bottom').reduce((n, p) => n + nails(p.finished.length, p.finished.width), 0),
  }
}

function line(
  kind: BomLine['kind'], label: string, materialId: string | null, qty: number, unit: BomLine['unit'], unitPrice: number | null,
): BomLine {
  return { kind, label, materialId, qty, unit, unitPrice, total: unitPrice == null ? null : Math.round(qty * unitPrice) }
}

/**
 * Materials, hardware and services, priced from the workshop's own price book
 * first and the shop catalogue second. A line with neither stays unpriced
 * (null) and is left out of the total rather than counted as zero.
 * So does one with a material whose list is still `toCome`: the catalogue may
 * have its price, and the workshop's price for any such board or band is not it.
 */
export function buildBom(input: {
  nesting: NestResult[]
  facadeOrder?: FacadeOrderLine[]
  slides?: SlidePairs[]
  edges: EdgeTotal[]
  hardware: HardwareCounts
  prices: PriceBook
  catalog: CatalogPrices
  toCome?: ListsToCome
}): { lines: BomLine[]; total: number | null; hasUnpriced: boolean } {
  const { nesting, edges, hardware, prices, catalog, toCome, facadeOrder = [], slides = [] } = input
  const priceOf = (kind: BomLine['kind'], id: string | null, own: number | null, chosen = id != null) =>
    (id == null ? null : prices.materials[id] ?? catalog[id]?.price ?? null) ?? (chosen && toCome?.has(kind) ? null : own)
  const sheets = prices.sheets
  const sheetPrice = (n: NestResult) =>
    n.material === 'back' ? sheets?.back ?? null
      : n.thickness === 16 ? sheets?.board16 ?? null
        : n.thickness === 18 ? sheets?.board18 ?? null : null

  const lines: BomLine[] = []
  // Whole sheets, as the nesting lays them out.
  for (const n of nesting) {
    // a drawer box's board is the chosen one or not as its name tells: a guess too while the list is not here
    const price = priceOf(n.material, n.materialId, sheetPrice(n), n.materialId != null || !!n.sheetGuessed)
    // offcut stock is free: only whole sheets are bought
    lines.push(line(n.material, `${n.material}_${n.thickness}`, n.materialId, n.sheets.filter((x) => !x.stockId).length, 'sheet', price))
  }
  // MDF doors: the facade shop prices them by the square metre.
  const mdf = new Map<string | null, number>()
  for (const f of facadeOrder) mdf.set(f.materialId, (mdf.get(f.materialId) ?? 0) + f.length * f.width * f.qty)
  for (const [id, mm2] of mdf) {
    // A catalogue MDF item is a whole sheet, priced per sheet: a finished door's price
    // per m² comes only from the workshop's price book.
    const perM2 = (id == null ? null : prices.materials[id] ?? null) ?? sheets?.mdfM2 ?? null
    lines.push(line('facade', 'facade_mdf', id, Math.round(mm2 / 1000) / 1000, 'm2', perM2))
  }
  for (const e of edges) {
    const own = prices.bandPerMeter?.[String(e.thickness) as keyof NonNullable<PriceBook['bandPerMeter']>] ?? null
    lines.push(line('edge', `edge_${e.thickness}x${e.width}`, e.materialId, e.metersWithWaste, 'm', priceOf('edge', e.materialId, own)))
  }
  for (const key of HARDWARE_KEYS) {
    if (hardware[key] > 0) lines.push(line('hardware', key, null, hardware[key], 'dona', prices.hardware[key]))
  }
  // Slide pairs, by type and length: one price for all.
  const bought = new Map<string, SlidePairs>()
  for (const s of slides) {
    const label = s.type ? `slide_${s.type}_${s.length}` : `slide_${s.length}`
    bought.set(label, { ...s, pairs: (bought.get(label)?.pairs ?? 0) + s.pairs })
  }
  for (const [label, { pairs }] of [...bought].sort((a, b) => b[1].length - a[1].length)) {
    lines.push(line('hardware', label, null, pairs, 'dona', prices.hardware.slide ?? null))
  }
  const sheetCount = nesting.reduce((n, x) => n + x.sheets.length, 0)
  if (sheetCount > 0) lines.push(line('service', 'cut', null, sheetCount, 'sheet', prices.cutPerSheet))
  const bandMeters = new Map<number, number>()
  for (const e of edges) {
    if (e.thickness > 0) bandMeters.set(e.thickness, (bandMeters.get(e.thickness) ?? 0) + e.metersWithWaste)
  }
  for (const [thickness, meters] of bandMeters) {
    const rate = prices.bandingPerMeter[String(thickness) as keyof PriceBook['bandingPerMeter']] ?? null
    lines.push(line('service', `banding_${thickness}`, null, meters, 'm', rate))
  }

  const pricedLines = lines.filter(l => l.total != null)
  const hasUnpriced = pricedLines.length < lines.length
  if (pricedLines.length === 0) return { lines, total: null, hasUnpriced }
  const subtotal = pricedLines.reduce((n, l) => n + (l.total as number), 0)
  if (prices.markupPercent > 0) {
    const markup = Math.round((subtotal * prices.markupPercent) / 100)
    lines.push({ kind: 'service', label: 'markup', materialId: null, qty: prices.markupPercent, unit: 'percent', unitPrice: subtotal, total: markup })
    return { lines, total: subtotal + markup, hasUnpriced }
  }
  return { lines, total: subtotal, hasUnpriced }
}
