/**
 * The pieces a room has to show. A piece made on /mebel that is empty now (its project was emptied or
 * deleted, `emptyMade`) is nowhere: not in the 3D or the plan, in no list, on no floor, in no design or
 * prompt. The saved room keeps it, in its place and its colours, for when it has something to show again.
 *
 * Every reader of the room's furniture goes through here; what writes the room back keeps the whole list
 * (__tests__/shownFurniture.readers.test.ts has the few that may).
 */
import { onFloor } from '@/lib/tabletop'
import type { PlacedFurniture } from '@/store/types'

interface Room { furniture: PlacedFurniture[]; emptyMade: string[] }

/** One answer for the same two lists, so a selector and a memo see no change where there is none. */
const answers = new WeakMap<PlacedFurniture[], WeakMap<string[], PlacedFurniture[]>>()

/** The room's pieces less the empty ones; what stood on one of those is back on the floor. The very same list when none is. */
export function shownFurniture({ furniture, emptyMade }: Room): PlacedFurniture[] {
  if (!emptyMade.length) return furniture
  const known = answers.get(furniture) ?? new WeakMap<string[], PlacedFurniture[]>()
  let shown = known.get(emptyMade)
  if (!shown) {
    const gone = new Set(furniture.filter((f) => emptyMade.includes(f.furniture_id)).map((f) => f.id))
    shown = gone.size === 0 ? furniture
      : furniture.filter((f) => !gone.has(f.id)).map((f) => (f.tabletop && gone.has(f.tabletop.id) ? onFloor(f) : f))
    known.set(emptyMade, shown)
    answers.set(furniture, known)
  }
  return shown
}
