import { round01 } from './edges'
import type { NestResult, Part } from './model'

/** What "Kesildi" keeps of the layout on the screen, to go on showing what was sawn: its sheets, and the
 *  trim they were laid out with; not what was said of it while the job could still be laid out otherwise. */
export function layoutToKeep(nesting: NestResult[], trim: number): NestResult[] {
  return nesting.map(({ material, materialId, thickness, sheet, sheets, utilization, unplaced }) =>
    ({ material, materialId, thickness, sheet, sheets, utilization, unplaced, trim }))
}

const pieceKey = (n: Pick<NestResult, 'material' | 'materialId' | 'thickness'>, id: string, length: number, width: number) =>
  [n.material, n.materialId ?? '-', n.thickness, id, round01(length), round01(width)].join('|')

/** Drawer box parts on the board they were sawn from. Whether that is the chosen one the catalogue tells
 *  (ownBoxBoards), and it may not be here yet, or have changed since. */
function onSawnBoard(part: Part, sawnFrom: Map<string, string | null>): Part {
  if (part.role !== 'drawer_side' && part.role !== 'drawer_end') return part
  const { chosenMaterialId, ...rest } = part
  const chosen = chosenMaterialId ?? part.materialId
  const from = sawnFrom.get(part.id)
  if (chosen == null || from === undefined || from === part.materialId) return part
  if (from === null) return { ...part, materialId: null, chosenMaterialId: chosen }
  return from === chosen ? { ...rest, materialId: chosen } : part
}

/**
 * A cut job's parts, on the boards they were sawn from, as long as they are the ones in the layout kept
 * of it: the same ids cut to the same sizes, board by board. null when the project was edited since (or
 * the layout cannot be read): it is laid out anew.
 */
export function sawnParts(parts: Part[], layout: NestResult[]): Part[] | null {
  try {
    const sawnFrom = new Map<string, string | null>()
    const sawn: string[] = []
    for (const n of layout) {
      if (n.unplaced.length > 0 || ![n.sheet.length, n.sheet.width, n.utilization].every(Number.isFinite)) return null
      for (const s of n.sheets) {
        if (![s.size.length, s.size.width, s.utilization, s.cuts.length, s.offcuts.length].every(Number.isFinite)) return null
        for (const p of s.placements) {
          sawnFrom.set(p.partId, n.materialId)
          sawn.push(p.rotated ? pieceKey(n, p.partId, p.width, p.length) : pieceKey(n, p.partId, p.length, p.width))
        }
      }
    }
    const placed = parts.map((p) => onSawnBoard(p, sawnFrom))
    const needed = placed.map((p) => pieceKey(p, p.id, p.cut.length, p.cut.width)).sort()
    sawn.sort()
    return needed.length === sawn.length && needed.every((k, i) => k === sawn[i]) ? placed : null
  } catch {
    return null
  }
}
