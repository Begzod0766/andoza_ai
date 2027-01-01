import type { Wall } from '@/store/roomStore'

/** What the server takes of a door or a window, in mm (backend/app/schemas/room.py, WallElement): it refuses the whole
 *  room for one beyond these. */
export const OPENING_MM = { width: [300, 5000], height: [300, 3500], sill: [0, 6000] } as const

const within = (mm: number, [min, max]: readonly [number, number]) => mm >= min && mm <= max // not NaN either

/** One size of an opening, as typed. */
export const sizeTaken = (size: keyof typeof OPENING_MM, mm: number) => within(mm, OPENING_MM[size])

/** The openings together are no bigger than their wall (backend/app/services/room_geometry.py, compute_metrics). */
export const openingsFit = ({ length, elements }: Pick<Wall, 'length'> & { elements: { width: number; height: number }[] }, ceilingMm: number) =>
  elements.reduce((area, e) => area + e.width * e.height, 0) <= length * ceilingMm

/** The server takes the wall with what is in it. */
export const wallTaken = (wall: Wall, ceilingMm: number) =>
  openingsFit(wall, ceilingMm)
  && wall.elements.every((e) => sizeTaken('width', e.width) && sizeTaken('height', e.height) && sizeTaken('sill', e.sill_height ?? 0))
