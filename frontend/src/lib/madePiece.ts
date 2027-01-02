/**
 * What a piece made on /mebel is to the studio. Its name is the user's own («Moyka osti», «Oshxona
 * garnituri») and says nothing of it, so everything here comes from its size and its project: a low row
 * goes under a window, a tall one does not, and a floor row with base cabinets holds the kitchen sink.
 */
import type { FurnitureRole } from '@/lib/furnitureRole'
import { isMade } from '@/lib/userShelf'
import type { PlacedFurniture, UserFurnitureEntry } from '@/store/types'

/** Up to this tall a piece stays under a window's sill (lib/placement's and the AI layout's 90 cm). */
export const LOW_MM = 900

/** How high a wall row's bottom is, mm: as the /mebel page draws it. */
export const MADE_WALL_BOTTOM_MM = 1400

/** Where it may stand and what may stand on it: a low row is as a desk, a tall one as a wardrobe. */
export function madeRole(e: UserFurnitureEntry): FurnitureRole {
  return Math.round(e.sizeM.h * 1000) <= LOW_MM ? 'desk' : 'wardrobe'
}

/** For the space planner and the AI layout, low or tall: a «desk» would be given a chair and the daylight. */
export const MADE_PLAN_ROLE: FurnitureRole = 'shelf'

/** A floor row with base cabinets: the kitchen sink stands in it, and the backsplash goes on its wall. */
export const holdsKitchenSink = (e: UserFurnitureEntry): boolean => e.mebelPart === 'floor' && !!e.hasBase

/** The shelf as the studio's store holds it: the models that have something to show, and the made ones that do not. */
export interface Shelf { userFurniture: readonly UserFurnitureEntry[]; emptyMade: readonly string[] }

/** Whether a placed piece's model was made on /mebel, one with nothing to show now included. */
export const isMadeId = (s: Shelf, furnitureId: string): boolean =>
  s.emptyMade.includes(furnitureId) || isMade(s.userFurniture.find((e) => e.id === furnitureId))

/** The pieces whose name says what they are (a sink, a shower, a bath): all but the made ones. The same list when none is. */
export function namedPieces(s: Shelf, furniture: PlacedFurniture[]): PlacedFurniture[] {
  return furniture.some((f) => isMadeId(s, f.furniture_id)) ? furniture.filter((f) => !isMadeId(s, f.furniture_id)) : furniture
}
