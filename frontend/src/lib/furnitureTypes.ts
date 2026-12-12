import type { FurnitureCategory } from '@/lib/furnitureCatalog'

/** The seller's 11 furniture types, in the order they are offered (seller categories,
 *  2026-12-12). Same codes as the backend's FURNITURE_CATEGORIES; the first seven old
 *  codes keep their meaning, only karavot reads «Yotoqxona mebeli» and lampa «Yoritish». */
export const FURNITURE_TYPES = [
  'oshxona', 'karavot', 'divan', 'stol', 'stul', 'shkaf', 'bolalar', 'ofis', 'hammom', 'lampa', 'boshqa',
] as const satisfies readonly FurnitureCategory[]

/** The room a new model is filed under, derived from its type now that the form asks no
 *  room: kitchen, bedroom and bathroom furniture belong there; anything else suits every
 *  room (null). Only for a new model: an edit never changes the stored room. */
export function roomTypeFor(c: FurnitureCategory): 'oshxona' | 'yotoqxona' | 'hammom' | null {
  switch (c) {
    case 'oshxona': return 'oshxona'
    case 'karavot': return 'yotoqxona'
    case 'hammom': return 'hammom'
    default: return null
  }
}
