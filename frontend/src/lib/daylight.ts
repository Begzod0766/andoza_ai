/**
 * Whether daylight can come into the room — the one rule the render prompt and the relight moods
 * go by. The backend has the same rule in `app/services/room_daylight.py`; change both together.
 *
 * Daylight comes through glass: a window (`deraza`) or a balcony door (`balkon`, a glazed door to
 * the balcony). A plain door (`eshik`) lets none in. A room drawn with walls but none of those has
 * no daylight: the render service, told "daylight from the windows", painted window-shaped sun
 * patches on the walls of such a room (prod, 2026-12-21, a children's room with no openings).
 *
 * A room with no walls known yet is left as it was (daylight), so nothing changes for it.
 */
import type { LightingMood } from '@/lib/api'
import type { Wall } from '@/store/types'

/** Opening types that let daylight in. */
export const GLAZED_OPENINGS: readonly string[] = ['deraza', 'balkon']

export function hasDaylight(walls: ReadonlyArray<Pick<Wall, 'elements'>> | null | undefined): boolean {
  if (!walls?.length) return true
  return walls.some((w) => (w.elements ?? []).some((e) => GLAZED_OPENINGS.includes(e.type)))
}

/** Relight moods that are sunlight through a window, and the lamp-lit mood each becomes in a room
 *  with no daylight (the backend swaps them the same way, for apps that still send them). */
export const SUN_MOOD_FALLBACK: Partial<Record<LightingMood, LightingMood>> = {
  midday_light: 'ambient_light',
  golden_light: 'warm_lamps',
  blue_hour_light: 'dimmed_mood',
}

/** The moods to offer: all of them, or with no daylight only the lamp-lit ones. */
export function moodsFor<M extends LightingMood>(moods: readonly M[], daylight: boolean): M[] {
  return daylight ? [...moods] : moods.filter((m) => !(m in SUN_MOOD_FALLBACK))
}
