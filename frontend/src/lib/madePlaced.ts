/**
 * The copies of a piece made on /mebel that stand in a room. Such a piece is its project's: it is as big as it was
 * made and called and priced as on the shelf now, whatever a room has saved of it, and what stands on one follows
 * its top. Nothing of this is written into the room: a project that changed is no edit of it.
 */
import { LOW_MM } from '@/lib/madePiece'
import { onFloor, onTable } from '@/lib/tabletop'
import type { PlacedFurniture } from '@/store/types'

/** What is known of a placed piece's model: metres, and of a made one what it is called and costs. */
export interface PlacedModel { w: number; d: number; h: number; made?: { name?: string; priceUzs?: number } }

/** How far from the edge of a top a thing stands at the least, metres (lib/tabletop tablesFor). */
const EDGE_M = 0.02

function madeCopy(f: PlacedFurniture, { name = f.name, priceUzs }: NonNullable<PlacedModel['made']>): PlacedFurniture {
  if (f.scaleOverride === undefined && f.lengthCm === undefined && f.name === name && f.unitPriceUzs === priceUzs) return f
  const { scaleOverride: _s, lengthCm: _l, unitPriceUzs: _p, ...rest } = f
  return { ...rest, name, ...(priceUzs !== undefined ? { unitPriceUzs: priceUzs } : {}) }
}

/** What stands on a made piece, on the top it has now; back on the floor when that is too high or too small for it. */
function onTop(f: PlacedFurniture, table: PlacedFurniture, top: PlacedModel, own: PlacedModel | undefined): PlacedFurniture {
  const link = f.tabletop!, k = f.scaleOverride ?? 1, heightMm = Math.round(top.h * 1000)
  const spare = (side: 'w' | 'd') => ((top[side] - (own?.[side] ?? 0) * k) / 2 - EDGE_M) * 1000
  const w = spare('w'), d = spare('d')
  if (heightMm > LOW_MM || w < -1e-6 || d < -1e-6) return onFloor(f)
  const within = (at: number, most: number) => Math.round(Math.max(-most, Math.min(most, at)))
  const dx = Math.abs(link.dx ?? 0) > w ? within(link.dx!, w) : link.dx
  const dy = Math.abs(link.dy ?? 0) > d ? within(link.dy!, d) : link.dy
  if (dx === link.dx && dy === link.dy) return f.elevationMm === heightMm ? f : { ...f, elevationMm: heightMm }
  return onTable({ ...f, elevationMm: heightMm, tabletop: { ...link, dx, dy } }, table)
}

/** The pieces as they stand, `modelOf` saying what each is. The very same list when no made piece changes anything. */
export function madePlaced(furniture: PlacedFurniture[], modelOf: (furnitureId: string) => PlacedModel | undefined): PlacedFurniture[] {
  const made = new Map(furniture.flatMap((f) => {
    const model = modelOf(f.furniture_id)
    return model?.made ? [[f.id, { table: f, model }] as const] : []
  }))
  if (made.size === 0) return furniture
  const now = furniture.map((f) => {
    const own = made.get(f.id), under = f.tabletop && made.get(f.tabletop.id)
    if (own) return madeCopy(f, own.model.made!)
    return under ? onTop(f, under.table, under.model, modelOf(f.furniture_id)) : f
  })
  return now.some((f, i) => f !== furniture[i]) ? now : furniture
}
