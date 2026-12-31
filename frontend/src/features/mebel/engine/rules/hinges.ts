import type { CabinetSpec, ConstructionDefaults } from '../model'
import { shelfSpans } from './carcass'

/** A shelf pin row lies this far under its shelf, mm. */
export const PIN_BELOW_SHELF = 5
/** A hinge plate's two holes, above and below the hinge's centre. */
export const PLATE_SPREAD = 16
/** End hinges stand 100 mm in from the door's ends, and never closer than 70 even when a shelf is in the way. */
const FROM_END = 100
const MIN_FROM_END = 70
/** The plate's own half height, and what its Ø5 holes keep from a Ø5 pin (centre to centre). */
const PLATE_HALF = 25
const HOLE_CLEAR = 9
/** How far a hinge may leave its even place. */
const MAX_SHIFT = 100

/** Hinges on each door of a cabinet this high. */
export function hingesPerDoor(cabinetHeight: number): number {
  return cabinetHeight <= 900 ? 2 : cabinetHeight <= 1600 ? 3 : 4
}

/** A plate centred at `y` clears a shelf's end and the pins under it. */
function clears(y: number, shelf: { bottom: number; top: number }): boolean {
  const pin = shelf.bottom - PIN_BELOW_SHELF
  return (y <= shelf.bottom - PLATE_HALF || y >= shelf.top + PLATE_HALF)
    && Math.abs(y - PLATE_SPREAD - pin) >= HOLE_CLEAR && Math.abs(y + PLATE_SPREAD - pin) >= HOLE_CLEAR
}

/**
 * Where the hinges of a cabinet's doors go, mm from the door's lower edge: spread
 * evenly, each moved just enough for its plate on the cabinet's side to clear the
 * shelves and their pins. Every door of a cabinet gets the same heights. `fits` is
 * false when some hinge has nowhere to go; it then stays at its even place.
 */
export function hingeHeights(cab: CabinetSpec, d: ConstructionDefaults): { heights: number[]; fits: boolean } {
  const doorY = d.facade.gap / 2
  const length = cab.height - d.facade.gap
  const shelves = shelfSpans(cab, d)
  const n = hingesPerDoor(cab.height)
  const step = (length - 2 * FROM_END) / (n - 1)
  // two neighbours moved towards each other must still leave room for both plates
  const reach = Math.min(MAX_SHIFT, step / 2 - PLATE_HALF)
  const offsets: number[] = []
  for (const by of [10, 1]) for (let o = by; o <= reach; o += by) offsets.push(o, -o)
  let fits = true
  const heights = Array.from({ length: n }, (_, k) => {
    const even = FROM_END + step * k
    const free = [0, ...offsets].map((o) => even + o)
      .find((u) => u >= MIN_FROM_END && u <= length - MIN_FROM_END && shelves.every((s) => clears(doorY + u, s)))
    if (free == null) fits = false
    return Math.round((free ?? even) * 10) / 10
  })
  return { heights, fits }
}

/** The hinged edge of each door seen from the front: a single door hangs on the side chosen for it, of two each on its outer side. */
export function hingeSides(doors: number, single: CabinetSpec['hinge']): ('left' | 'right')[] {
  if (doors === 1) return [single === 'right' ? 'right' : 'left']
  return Array.from({ length: doors }, (_, i) => (i === 0 ? 'left' : 'right'))
}
