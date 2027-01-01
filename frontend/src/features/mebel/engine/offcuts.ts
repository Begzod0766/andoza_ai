import type { NestResult, StockPiece } from './model'

/** The stock pieces a layout cuts from: they leave the store when the job is cut. */
export function usedStockIds(nesting: NestResult[]): string[] {
  return nesting.flatMap((n) => n.sheets.flatMap((s) => (s.stockId ? [s.stockId] : [])))
}

/** As many as the store holds, and "Kesildi" may bring (MAX_OFFCUTS in backend/app/schemas/mebel.py). */
const MOST = 500

/** What a layout leaves (each bin's offcuts, already at least 200 × 200): they enter the store when the
 *  job is cut, the largest of them when there are more than it holds. */
export function producedOffcuts(nesting: NestResult[]): Omit<StockPiece, 'id'>[] {
  // cut sizes carry 0.4 mm bands, so free rectangles can be fractional: keep the whole millimetres
  const left = nesting.flatMap((n) => n.sheets.flatMap((s) => s.offcuts
    .map((r) => ({ material: n.material, materialId: n.materialId, thickness: n.thickness, length: Math.floor(r.length), width: Math.floor(r.width) }))
    .filter((o) => o.length >= 200 && o.width >= 200)))
  return left.length <= MOST ? left : left.sort((a, b) => b.length * b.width - a.length * a.width).slice(0, MOST)
}
