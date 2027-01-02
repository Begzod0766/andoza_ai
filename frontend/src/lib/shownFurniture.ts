/**
 * The pieces a room has to show. A piece made on /mebel that is empty now (its project was emptied or
 * deleted, `emptyMade`) is nowhere: not in the 3D or the plan, in no list, on no floor, in no design or
 * prompt. The saved room keeps it, in its place and its colours, for when it has something to show again.
 * One that has something to show is as its project is now (lib/madePlaced).
 *
 * Every reader of the room's furniture goes through here; what writes the room back keeps the whole list
 * (__tests__/shownFurniture.readers.test.ts has the few that may).
 */
import type { CatalogFurniture } from '@/lib/api'
import { FURNITURE_CATALOG } from '@/lib/furnitureCatalog'
import { madePlaced, type PlacedModel } from '@/lib/madePlaced'
import { onFloor } from '@/lib/tabletop'
import { isMade } from '@/lib/userShelf'
import type { PlacedFurniture, UserFurnitureEntry } from '@/store/types'

interface Room {
  furniture: PlacedFurniture[]
  emptyMade: string[]
  /** The shelf, and the shops' rows: what the room's pieces are. Left out, they are as the room has them. */
  userFurniture?: UserFurnitureEntry[]
  catalogFurniture?: CatalogFurniture[]
}

/** One answer for the same lists, so a selector and a memo see no change where there is none. */
interface Answer { then: WeakMap<object, Answer>; shown?: PlacedFurniture[] }
const answers: Answer = { then: new WeakMap() }
function answerFor(...lists: object[]): Answer {
  return lists.reduce<Answer>((at, list) => {
    const next = at.then.get(list) ?? { then: new WeakMap() }
    at.then.set(list, next)
    return next
  }, answers)
}

/** The made ones of a shelf, by id; null when there are none, as on most accounts. */
const madeOn = new WeakMap<UserFurnitureEntry[], Map<string, UserFurnitureEntry> | null>()
function madeOf(shelf: UserFurnitureEntry[]) {
  let made = madeOn.get(shelf)
  if (made === undefined) {
    made = new Map(shelf.filter(isMade).map((e) => [e.id, e]))
    if (made.size === 0) made = null
    madeOn.set(shelf, made)
  }
  return made
}

const NO_ROWS: CatalogFurniture[] = []

/** The pieces that are not empty; what stood on one of those is back on the floor. */
function notEmpty(furniture: PlacedFurniture[], emptyMade: string[]): PlacedFurniture[] {
  if (!emptyMade.length) return furniture
  const answer = answerFor(furniture, emptyMade)
  if (!answer.shown) {
    const gone = new Set(furniture.filter((f) => emptyMade.includes(f.furniture_id)).map((f) => f.id))
    answer.shown = gone.size === 0 ? furniture
      : furniture.filter((f) => !gone.has(f.id)).map((f) => (f.tabletop && gone.has(f.tabletop.id) ? onFloor(f) : f))
  }
  return answer.shown
}

/** The room's pieces as they are now, less the empty ones. The very same list when there is nothing to say of any. */
export function shownFurniture({ furniture, emptyMade, userFurniture, catalogFurniture = NO_ROWS }: Room): PlacedFurniture[] {
  const there = notEmpty(furniture, emptyMade)
  const made = userFurniture && madeOf(userFurniture)
  if (!made) return there
  const answer = answerFor(there, userFurniture, catalogFurniture)
  answer.shown ??= madePlaced(there, (id): PlacedModel | undefined => {
    const own = made.get(id)
    if (own) return { ...own.sizeM, made: own }
    const row = catalogFurniture.find((c) => c.id === id)
    return userFurniture.find((e) => e.id === id)?.sizeM
      ?? (row ? { w: (row.footprint_w ?? 0) / 100, d: (row.footprint_d ?? 0) / 100, h: (row.height_cm ?? 0) / 100 } : undefined)
      ?? FURNITURE_CATALOG.find((e) => e.id === id)?.sizeM
  })
  return answer.shown
}
