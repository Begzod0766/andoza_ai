import type { PartRole } from './model'

export type EdgeCode = 'L1' | 'L2' | 'W1' | 'W2'
export type EdgeName = 'front' | 'back' | 'top' | 'bottom' | 'left' | 'right'

const UPRIGHT = { L1: 'front', L2: 'back', W1: 'top', W2: 'bottom' } as const
const FLAT = { L1: 'front', L2: 'back', W1: 'left', W2: 'right' } as const

/**
 * Which edge of the assembled cabinet each code is: one table for the bands, the
 * holes and the drawings, so "W1" never means two ends of one part. A door and a
 * drawer front are named as seen from the front.
 */
const NAMES: Partial<Record<PartRole, Record<EdgeCode, EdgeName>>> = {
  side_left: UPRIGHT,
  side_right: UPRIGHT,
  bottom: FLAT,
  top: FLAT,
  rail_front: FLAT,
  rail_back: FLAT,
  shelf: FLAT,
  door: { L1: 'left', L2: 'right', W1: 'top', W2: 'bottom' },
  drawer_front: { L1: 'top', L2: 'bottom', W1: 'left', W2: 'right' },
  // its length runs up it, with the grain
  drawer_front_vertical: { L1: 'left', L2: 'right', W1: 'top', W2: 'bottom' },
  drawer_side: { L1: 'top', L2: 'bottom', W1: 'front', W2: 'back' },
  drawer_end: { L1: 'top', L2: 'bottom', W1: 'left', W2: 'right' },
}

/** null: an HDF sheet or a free part, whose edges have no name but their code. */
export function edgeNames(role: PartRole): Record<EdgeCode, EdgeName> | null {
  return NAMES[role] ?? null
}

/** What face A of a drilled part is, and with it face B: the inside of an upright part, the top of a flat one. */
export function faceName(role: PartRole, face: 'A' | 'B'): 'inner' | 'outer' | 'upper' | 'under' {
  const flat = NAMES[role] === FLAT
  return face === 'A' ? (flat ? 'upper' : 'inner') : flat ? 'under' : 'outer'
}

/** The end edge a hole's `u` is measured from: the lower end of an upright part, the left end of a flat one. */
export function startEnd(role: PartRole): 'W1' | 'W2' {
  return NAMES[role]?.W2 === 'bottom' ? 'W2' : 'W1'
}
