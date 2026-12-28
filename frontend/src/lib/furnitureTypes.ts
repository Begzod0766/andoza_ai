import type { FurnitureCategory, FurniturePlacement } from '@/lib/furnitureCatalog'

/** The seller's 15 furniture types, in the order they are offered (seller categories,
 *  2026-12-12). Same codes as the backend's FURNITURE_CATEGORIES; the first seven old
 *  codes keep their meaning, only karavot reads «Yotoqxona mebeli» and lampa «Yoritish». */
export const FURNITURE_TYPES = [
  'oshxona', 'karavot', 'divan', 'stol', 'stul', 'shkaf', 'bolalar', 'ofis', 'hammom', 'lampa', 'gilam', 'parda', 'maishiy_texnika', 'dekor', 'boshqa',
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

/** A mirror or a mirror cabinet, by name: "ko'zgu" is a looking-glass, "ko'zguli shkaf" a bathroom's mirror cabinet. */
const MIRROR_NAME = /ko.?zgu|зеркал|mirror/i
/** "Oyna" names a mirror in a shop's list, but "oynali shkaf" is a wardrobe with mirror doors. */
const OYNA_NAME = /oyna/i
/** A cupboard or another standing piece: with "oyna" in its name it still stands on the floor. */
const CUPBOARD_NAME = /shkaf|шкаф|cabinet|tumb|тумб|wardrobe/i
/** Hung on a wall by name: a wall shelf or cabinet, a sconce. Latin, Uzbek and Russian. */
const HUNG_NAME = /devorga|devor\s+(?:javon|shkaf|tokcha)|tokcha|osma|osiladigan|навесн|настенн|devoriy|wall[\s-]?(?:mount|shelf|cabinet|hung)|\bpolka\b|(?<![а-яё])полк|javoncha|\bbra\b|(?<![а-яё])бра(?![а-яё])|sconce/i
/** Stands on the floor whatever else its name says: a wardrobe with mirror doors, a dressing table. */
const FLOOR_NAME = /kupe|купе|garderob|гардероб|kiyim\s+shkaf|trelyaj|трельяж|tryumo|трюмо|komod|комод|stellaj|стеллаж|напольн|\bfloor\b/i
/** A lamp that stands on the floor or a table. */
const FLOOR_LAMP_NAME = /torsh[ei]r|торшер|floor\s*lamp|stol\s+chiro|настольн|table\s*lamp|напольн/i
/** A lamp on a wall. */
const WALL_LAMP_NAME = /\bbra\b|(?<![а-яё])бра(?![а-яё])|sconce|devor|настенн|wall/i
/** A chandelier or a pendant, whatever type it was filed under. */
const CHANDELIER_NAME = /qandil|lyustra|люстр|chandelier|pendant|shiftga|потолоч|ceiling/i

/**
 * Where a seller's new model goes in the studio (pol, devor or shift), from its type and name: a lamp
 * hangs from the ceiling unless it is named a floor (table) lamp or a sconce; a mirror, a mirror cabinet
 * or a hung shelf goes on a wall; the rest stand on the floor. The form fills its «Joylashuv» with this
 * until the seller picks one (audit of 2026-12-12: every seller model was «pol», so a chandelier stood
 * on the floor).
 */
export function placementFor(c: FurnitureCategory, name: string): FurniturePlacement {
  if (c === 'parda') return 'devor'
  if (c === 'gilam') return 'pol'
  const n = name ?? ''
  if (c === 'lampa') {
    if (FLOOR_LAMP_NAME.test(n)) return 'pol'
    if (WALL_LAMP_NAME.test(n)) return 'devor'
    return 'shift'
  }
  if (CHANDELIER_NAME.test(n)) return 'shift'
  if (FLOOR_NAME.test(n)) return 'pol'
  if (HUNG_NAME.test(n) || MIRROR_NAME.test(n)) return 'devor'
  // An "oynali shkaf" stands on the floor, except a bathroom's: that is the cabinet over the basin.
  if (OYNA_NAME.test(n) && (c === 'hammom' || !CUPBOARD_NAME.test(n))) return 'devor'
  return 'pol'
}
