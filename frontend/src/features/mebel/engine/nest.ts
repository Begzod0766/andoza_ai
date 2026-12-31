import type { CutGroup, NestCut, NestedSheet, NestPlacement, NestRect, NestResult, StockPiece } from './model'

/**
 * The cutting layout: each board's parts on as few sheets as a panel saw can
 * cut. Every placement splits the free rectangle it lands in by straight
 * cuts that run its whole length (guillotine), so the layout can be sawn.
 * Sixteen orderings and rules are tried and the best kept: fewest sheets,
 * then the emptiest last sheet (it leaves the biggest offcut). Deterministic.
 */

const MIN_OFFCUT = 200

interface Item { partId: string; length: number; width: number; canRotate: boolean; index: number }
interface Sheet { free: NestRect[]; placements: NestPlacement[]; cuts: NestCut[]; area: number; size: { length: number; width: number }; stockId?: string }
type Order = (a: Item, b: Item) => number
type Fit = 'baf' | 'bssf'
type Split = 'sas' | 'las'

const ORDERS: Order[] = [
  (a, b) => b.length * b.width - a.length * a.width,
  (a, b) => Math.max(b.length, b.width) - Math.max(a.length, a.width),
  (a, b) => b.width - a.width,
  (a, b) => b.length + b.width - (a.length + a.width),
]
const FITS: Fit[] = ['baf', 'bssf']
const SPLITS: Split[] = ['sas', 'las']

function score(r: NestRect, l: number, w: number, fit: Fit): [number, number] {
  const dl = r.length - l
  const dw = r.width - w
  return fit === 'baf'
    ? [r.length * r.width - l * w, Math.min(dl, dw)]
    : [Math.min(dl, dw), Math.max(dl, dw)]
}

/** The best free rectangle on one sheet for an item, either way round if it may turn. */
function bestSpot(sheet: Sheet, item: Item, fit: Fit) {
  let best: { rect: number; l: number; w: number; rotated: boolean; s: [number, number] } | null = null
  const ways = item.canRotate && item.length !== item.width
    ? [[item.length, item.width, false], [item.width, item.length, true]] as const
    : [[item.length, item.width, false]] as const
  sheet.free.forEach((r, i) => {
    for (const [l, w, rotated] of ways) {
      if (l > r.length || w > r.width) continue
      const s = score(r, l, w, fit)
      if (!best || s[0] < best.s[0] || (s[0] === best.s[0] && s[1] < best.s[1])) best = { rect: i, l, w, rotated, s }
    }
  })
  return best as { rect: number; l: number; w: number; rotated: boolean } | null
}

function place(sheet: Sheet, item: Item, spot: { rect: number; l: number; w: number; rotated: boolean }, split: Split, kerf: number) {
  const r = sheet.free[spot.rect]
  const { l, w } = spot
  sheet.free.splice(spot.rect, 1)
  sheet.placements.push({ partId: item.partId, x: r.x, y: r.y, length: l, width: w, rotated: spot.rotated })
  sheet.area += l * w
  const restL = r.length - l - kerf
  const restW = r.width - w - kerf
  // Which full-length cut comes first: across the rectangle (horizontal) or along it.
  const horizontal = split === 'sas' ? r.length - l < r.width - w : r.length - l >= r.width - w
  const along = (y: number, x1: number, x2: number) =>
    sheet.cuts.push({ x1, y1: y, x2, y2: y, order: sheet.cuts.length + 1, direction: 'along', offset: w })
  const across = (x: number, y1: number, y2: number) =>
    sheet.cuts.push({ x1: x, y1, x2: x, y2, order: sheet.cuts.length + 1, direction: 'across', offset: l })
  // A part short of its rectangle's edge is cut there even when the strip left over is
  // no wider than the kerf (it turns to dust); only a strip wider than that is kept.
  const roomL = r.length - l > 0
  const roomW = r.width - w > 0
  if (horizontal) {
    if (roomW) along(r.y + w, r.x, r.x + r.length)
    if (restW > 0) sheet.free.push({ x: r.x, y: r.y + w + kerf, length: r.length, width: restW })
    if (roomL) across(r.x + l, r.y, r.y + w)
    if (restL > 0) sheet.free.push({ x: r.x + l + kerf, y: r.y, length: restL, width: w })
  } else {
    if (roomL) across(r.x + l, r.y, r.y + r.width)
    if (restL > 0) sheet.free.push({ x: r.x + l + kerf, y: r.y, length: restL, width: r.width })
    if (roomW) along(r.y + w, r.x, r.x + l)
    if (restW > 0) sheet.free.push({ x: r.x, y: r.y + w + kerf, length: l, width: restW })
  }
}

function packOnce(
  items: Item[], sheet: { length: number; width: number }, kerf: number, trim: number, fit: Fit, split: Split,
  stock: StockPiece[] = [],
) {
  const work: NestRect = { x: trim, y: trim, length: sheet.length - 2 * trim, width: sheet.width - 2 * trim }
  // Stock pieces are tried before any whole sheet is opened. A sawn edge needs no trim.
  const sheets: Sheet[] = stock.map((p) => ({
    free: [{ x: 0, y: 0, length: p.length, width: p.width }], placements: [], cuts: [], area: 0,
    size: { length: p.length, width: p.width }, stockId: p.id,
  }))
  const unplaced: Item[] = []
  for (const item of items) {
    let done = false
    for (const s of sheets) {
      const spot = bestSpot(s, item, fit)
      if (spot) { place(s, item, spot, split, kerf); done = true; break }
    }
    if (done) continue
    const fresh: Sheet = { free: work.length > 0 && work.width > 0 ? [{ ...work }] : [], placements: [], cuts: [], area: 0, size: { ...sheet } }
    const spot = bestSpot(fresh, item, fit)
    if (!spot) { unplaced.push(item); continue }
    place(fresh, item, spot, split, kerf)
    sheets.push(fresh)
  }
  // a stock piece no part landed on is not used
  return { sheets: sheets.filter((x) => !x.stockId || x.placements.length > 0), unplaced }
}

const sameBoard = (p: StockPiece, g: CutGroup) => p.material === g.material && (p.materialId ?? null) === (g.materialId ?? null)

/** The store's pieces of this board that are passed over only for their thickness, though one of
 *  the parts `bought` sheets are opened for would lie on them. `known`: this board's thicknesses in
 *  the project: a piece of one of those is kept for its own. */
function otherThickness(board: CutGroup, bought: Item[], stock: StockPiece[], known: Set<number>): NestResult['otherThickness'] {
  const holds = (p: StockPiece, i: Item) =>
    (i.length <= p.length && i.width <= p.width) || (i.canRotate && i.width <= p.length && i.length <= p.width)
  const left = stock.filter((p) => sameBoard(p, board) && !known.has(p.thickness) && bought.some((i) => holds(p, i)))
  if (left.length === 0) return undefined
  return { count: left.length, thicknesses: [...new Set(left.map((p) => p.thickness))].sort((a, b) => a - b) }
}

/** `sheetOf`: the whole sheet a board is bought in, one size for all or by board. */
export function nestSheets(
  groups: CutGroup[],
  sheetOf: { length: number; width: number } | ((board: CutGroup) => { length: number; width: number }),
  opts: { kerf: number; trim: number },
  stock: StockPiece[] = [],
): NestResult[] {
  const boards = new Map<string, { head: CutGroup; items: Item[] }>()
  for (const g of groups) {
    const key = `${g.material}|${g.materialId ?? '-'}|${g.thickness}`
    const b = boards.get(key) ?? { head: g, items: [] }
    for (const partId of g.partIds) {
      b.items.push({ partId, length: g.cut.length, width: g.cut.width, canRotate: g.grain === 'none', index: b.items.length })
    }
    boards.set(key, b)
  }
  return [...boards.values()].map(({ head, items }) => {
    const sheet = typeof sheetOf === 'function' ? sheetOf(head) : sheetOf
    // this board's stock, largest first
    const pieces = stock
      .filter((p) => sameBoard(p, head) && p.thickness === head.thickness)
      .sort((a, b) => b.length * b.width - a.length * a.width)
    let best: ReturnType<typeof packOnce> | null = null
    // Every attempt also runs with turning off: turning a plain part can only be offered,
    // never cost a sheet.
    const upright = items.map((i) => ({ ...i, canRotate: false }))
    for (const pool of items.some((i) => i.canRotate) ? [items, upright] : [items])
    for (const order of ORDERS) {
      const sorted = [...pool].sort((a, b) => order(a, b) || a.index - b.index)
      for (const fit of FITS) {
        for (const split of SPLITS) {
          const run = packOnce(sorted, sheet, opts.kerf, opts.trim, fit, split, pieces)
          // Placing every part comes first: a run that leaves a part out can look
          // a sheet cheaper only because that part is missing. Then fewest whole
          // sheets bought (stock is free), then the emptiest last whole sheet.
          const rb = run.sheets.filter((x) => !x.stockId)
          const bb = best ? best.sheets.filter((x) => !x.stockId) : []
          if (!best || run.unplaced.length < best.unplaced.length
            || (run.unplaced.length === best.unplaced.length && rb.length < bb.length)
            // fewer stock pieces opened keeps the store from breaking up
            || (run.unplaced.length === best.unplaced.length && rb.length === bb.length
              && run.sheets.length - rb.length < best.sheets.length - bb.length)
            || (run.unplaced.length === best.unplaced.length && rb.length === bb.length
              && run.sheets.length - rb.length === best.sheets.length - bb.length && rb.length > 0
              && rb[rb.length - 1].area < bb[bb.length - 1].area)) {
            best = run
          }
        }
      }
    }
    const run = best ?? { sheets: [], unplaced: [] }
    const used = run.sheets.reduce((n, s) => n + s.area, 0)
    const sheets: NestedSheet[] = run.sheets.map((s) => ({
      placements: s.placements,
      cuts: s.cuts,
      offcuts: s.free.filter((r) => r.length >= MIN_OFFCUT && r.width >= MIN_OFFCUT),
      utilization: s.area / (s.size.length * s.size.width),
      size: { ...s.size },
      ...(s.stockId ? { stockId: s.stockId } : {}),
    }))
    const onWhole = new Set(run.sheets.filter((s) => !s.stockId).flatMap((s) => s.placements.map((p) => p.partId)))
    const known = new Set(groups.filter((g) => g.material === head.material && g.materialId === head.materialId).map((g) => g.thickness))
    const other = otherThickness(head, items.filter((i) => onWhole.has(i.partId)), stock, known)
    const binArea = run.sheets.reduce((n, s) => n + s.size.length * s.size.width, 0)
    return {
      material: head.material,
      materialId: head.materialId,
      thickness: head.thickness,
      sheet: { ...sheet },
      sheets,
      utilization: binArea ? used / binArea : 0,
      unplaced: run.unplaced.map((i) => i.partId),
      ...(other ? { otherThickness: other } : {}),
    }
  })
}
