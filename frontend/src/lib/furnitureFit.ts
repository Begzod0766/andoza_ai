import type { RoomGeometry } from '@/store/types'
import type { FurnitureRole } from '@/lib/furnitureRole'
import { blocksOpening, roomModel, type Rect } from '@/lib/aiDesignLayout'
import { CEILING_GAP_MM } from '@/lib/modelSize'

/** Stand tall enough to darken a window, as the AI layout reads them (lib/placement TALL_ROLES). */
const TALL = new Set<FurnitureRole>(['wardrobe', 'shelf', 'tv_unit'])

/** `made`: on /mebel, and drawn as big as it was made; its `heightMm` is asked of such a one alone. */
export interface FitPiece { id: string; name: string; role: FurnitureRole | undefined; rect: Rect; heightMm?: number; made?: boolean }
/** 'outside': it sticks out of the room, through a wall or an opening in it; 'door': it stands in a door's swing; 'window': a tall piece before a window;
 *  'ceiling': a made piece as high as the room, or higher (`over`). */
export interface FitWarning { id: string; name: string; kind: 'outside' | 'door' | 'window' | 'ceiling'; made?: boolean; over?: boolean }

/**
 * The pieces standing where they cannot (prod e2e 2026-11-18: a 4 m kitchen set stood 1 m through a 3.5 m
 * kitchen's wall and window with no word). A warning only, nothing is moved. A rug lies on the floor and
 * is walked over: only one that leaves the room is flagged.
 *
 * A made piece is not brought under the ceiling as another model is (lib/modelSize ceilingFitScale): it is flagged
 * from the height where that one would begin to shrink. One through a wall as well is said twice.
 */
export function furnitureFitWarnings(pieces: readonly FitPiece[], geometry: RoomGeometry, ceilingMm = 0): FitWarning[] {
  const model = roomModel(geometry)
  const out: FitWarning[] = []
  for (const p of pieces) {
    const made = p.made ? { made: true } : {}
    // A piece is placed WALL_GAP off its wall; a centimetre of slack keeps one dragged flush from flagging.
    const slack: Rect = { ...p.rect, w: Math.max(0, p.rect.w - 0.02), d: Math.max(0, p.rect.d - 0.02) }
    if (!model.inside(slack)) out.push({ id: p.id, name: p.name, kind: 'outside', ...made })
    else if (p.role === 'rug') continue
    else if (blocksOpening(slack, false, model, { doors: true, windows: false })) out.push({ id: p.id, name: p.name, kind: 'door', ...made })
    else if (p.role && TALL.has(p.role) && blocksOpening(slack, true, model, { doors: false, windows: true })) out.push({ id: p.id, name: p.name, kind: 'window', ...made })
    if (p.made && p.heightMm && ceilingMm > 0 && p.heightMm >= ceilingMm - CEILING_GAP_MM) out.push({ id: p.id, name: p.name, kind: 'ceiling', made: true, over: p.heightMm > ceilingMm })
  }
  return out
}
