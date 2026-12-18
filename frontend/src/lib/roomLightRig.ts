/**
 * The studio's two fill lights, as numbers.
 *
 * `SceneLighting` (three-d/SceneEnvironment) mounts them; `wallpaperPhotoTone`
 * works out from them how bright a wall the sun does not reach comes out on
 * screen. Both read this file so the two cannot drift apart: a fill changed in
 * the JSX alone would leave every shop wallpaper calibrated against a room that
 * no longer exists.
 */

/** Flat visibility floor — see the long note at the `<ambientLight>` in SceneLighting. */
export const AMBIENT_FILL_COLOR = '#FFFFFF'
export const AMBIENT_FILL_INTENSITY = 1.0

/** Cool sky bounce over a warm floor bounce, scaled by daylight. */
export const SKY_FILL_COLOR = '#DCE8FF'
export const SKY_FILL_GROUND_COLOR = '#CFC6B4'
export const SKY_FILL_INTENSITY = 0.35

/** The least daylight the sky fill ever runs at (late hours stay legible). */
export const SKY_FILL_DAYLIGHT_FLOOR = 0.55

/**
 * How much of `SKY_FILL_INTENSITY` the sky fill gives with the sun at this
 * altitude: it follows the sun down to the floor above, never below it.
 */
export function skyFillDaylight(sunAltitudeDeg: number): number {
  return Math.max(
    SKY_FILL_DAYLIGHT_FLOOR,
    Math.pow(Math.sin(Math.max(sunAltitudeDeg, 0) * (Math.PI / 180)), 0.6),
  )
}
