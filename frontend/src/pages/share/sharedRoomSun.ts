import { sunPosition, siteOf, type SunState } from "@/lib/sunPosition";
import type { DesignState } from "@/store/types";
import { SUN_INTENSITY } from "@/pages/studio/three-d/SceneEnvironment";

/**
 * The shared room's light, against the Studio's (review 2026-12-21, 09-e).
 *
 * Nothing about time or lamps is saved with a room: the Studio's clock (`sunHour`, uiSlice) opens
 * at the wall-clock hour and is never persisted, and its «lamps on» / «scene light on» switches are
 * page state that start on. So there is no saved setting for this page to read, and it takes the
 * explicit defaults below. The lamps then match the Studio as it opens: on, at the daylight lamp
 * gain (`LampGainContext`'s default, the value the Studio provides with the scene light on — not
 * multiplied again here).
 *
 * The one real difference was the sun's strength: this page gave 1.3 on a desktop (1.0 on a phone)
 * while the Studio's sun has been SUN_INTENSITY for every device since 2026-10-02. It now takes
 * the Studio's value. The sun's direction is the clock's, at a fixed midday: the Studio pins its
 * sun to the moonrise sky (lib/skyPinnedSun). The shared view uses the same sky but keeps the saved facing.
 */
export const SHARED_ROOM_HOUR = 13;

export function sharedRoomSun(designState: Pick<DesignState, "location" | "facing">, dayOfYear: number): SunState {
  return sunPosition({
    hour: SHARED_ROOM_HOUR,
    dayOfYear,
    ...siteOf(designState.location),
    facing: designState.facing,
    peakIntensity: SUN_INTENSITY,
  });
}
