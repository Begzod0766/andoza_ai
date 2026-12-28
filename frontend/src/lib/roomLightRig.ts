/**
 * The studio's room light, as numbers — and the one calibration that makes a material show on
 * screen at its own colour (design 2026-12-18, «colours as in the shop»).
 *
 * `SceneLighting` (three-d/SceneEnvironment) mounts the fills and the sun from here, and the lamps
 * (three-d/LightingComponents) take their gain from here, so the calibration lives in one place.
 *
 * ── The problem ──────────────────────────────────────────────────────────────────────────────
 * A wall the sun does not reach was lit by the two fills alone: ambient 1.0 plus the hemisphere's
 * 0.35 × 0.55 (its daylight floor, which the sun pinned to the sky always sits at), about 1.13 in
 * all (1.28 on average now, with the wall shape fill below). Three's Lambert BRDF divides irradiance by π, so that wall sent back 0.36 of its albedo, and
 * ACES Filmic at 1.15 then pulled the mid-tones down further: #FFFFFF paint read 178–187/255, a
 * shop wallpaper 26–34 % darker than its photo (#585), and the render source carried the same.
 *
 * ── The fix ──────────────────────────────────────────────────────────────────────────────────
 * 1. Tone mapping: Khronos PBR Neutral, at an exposure that matches the old ACES in the shadows
 *    and mid-tones (lib/studioToneMapping). Neutral is `x − 0.04` from x ≈ 0.08 to 0.76.
 * 2. Every analytic light of the room (the fills, the wall shape fill, the sun) is multiplied by one gain,
 *    `ROOM_LIGHT_GAIN`, so that on that wall
 *
 *        exposure × gain × E_wall / π  =  K      (the white-wall screen gain)
 *
 *    i.e. the tone mapper receives K × albedo. K is not 1 because Neutral subtracts 0.04: K is
 *    solved (below) so that grey photo tones from sRGB 0.4 to 1.0 — every shop paper, floor and
 *    paint measured — come back closest to themselves on BOTH kinds of wall: the pair the wall
 *    shape fill faces (A/C) and the pair it does not (B/D), each receiving K × its own
 *    irradiance / the reference. That gives K ≈ 1.20 and a gain ≈ 2.0; a grey then reads about
 *    5 % under itself on B/D and 6 % over on A/C, so the corners keep a visible step.
 * 3. Because the sun and the fills get the same gain, every ratio between them is what it was:
 *    a sunlit patch is as much brighter than the shade as before, the floor/wall/ceiling
 *    differences the hemisphere makes are the same. The room is lit to a different LEVEL, not in a
 *    different SHAPE, which is what keeps it from going flat.
 * 4. The lamps get a gain of their own, `ROOM_DAYLIGHT_LAMP_GAIN`, while the daylight rig is on.
 *    The default array lights the floor hard — 1.9 at the middle of a 3 × 4 m room, 0.56 in a
 *    corner, against a floor fill of about 1.16 — which under ACES's shoulder read as a lift, and
 *    under a straight line would read as a floor a third brighter than its photo. The floor gets
 *    none of the wall shape fill, so without lamps it sits a few percent under its colour; at
 *    0.33 the lamps bring the middle of that floor to 10 % over its photo, halfway out 6 %, a
 *    corner to its photo: the pool still shows, the colour is still the shop's. With the scene light off the lamps ARE
 *    the light and keep their full strength (see `ThreeDCanvasScene`).
 *
 * The hues are untouched: ambient is white, and the hemisphere's cool sky over warm ground mixes to
 * within ~1 % of neutral on a wall. Nothing else needs a correction of its own — the old
 * per-material wallpaper gain (#585) is gone, as it would now double-correct.
 */
import { linearToSrgbHex, srgbHexToLinear, type LinearRgb } from './moonriseSky'
import { SKY_SUN_ALTITUDE_DEG } from './skyPinnedSun'
import { neutralToneMap, STUDIO_TONE_MAPPING_EXPOSURE } from './studioToneMapping'

type Rgb = [number, number, number]

/** Flat visibility floor — see the long note at the `<ambientLight>` in SceneLighting. */
export const AMBIENT_FILL_COLOR = '#FFFFFF'
export const AMBIENT_FILL_INTENSITY = 1.0

/** Cool sky bounce over a warm floor bounce, scaled by daylight. */
export const SKY_FILL_COLOR = '#DCE8FF'
export const SKY_FILL_GROUND_COLOR = '#CFC6B4'
export const SKY_FILL_INTENSITY = 0.35

/**
 * The wall shape fill: two level, shadowless white directional lights. In the reference room
 * they come from ±z. In daylight windowFills redistributes the same mean between the four
 * wall directions, staying within these calibration extremes. Floor and ceiling get neither.
 *
 * It replaces the 0.92 / 0.82 the paint colour itself used to be multiplied by on alternate walls
 * so that two neighbouring walls would not read as one flat sheet — a cue paid for by showing the
 * paint 8 % or 18 % off the colour picked. As light it does the same job without touching the
 * colour, works on every covering (a shop paper was never shaded), and gives furniture a side
 * that faces the light. 0.25 gives neighbouring walls a 1.22 : 1 contrast (linear), most of the ~1.3 the old
 * colour factors gave, and because the calibration is to their average, each sits within ~6 % of
 * its own colour on screen.
 */
export const WALL_SHAPE_FILL_INTENSITY = 0.25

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

/** Rec.709 luminance of a linear colour. */
export function luminance(rgb: readonly number[]): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/**
 * The irradiance on a vertical wall from the fills before any gain, in the units three's Lambert
 * term divides by π. A hemisphere light lights a wall (normal at 90° to its axis) with the plain
 * average of its two colours; `shape` is how much of the wall shape fill the wall faces (1 for a
 * ±z wall, 0 for a ±x wall). The reference — what the calibration aims at — is their average.
 */
export function referenceWallIrradiance(
  sunAltitudeDeg: number = SKY_SUN_ALTITUDE_DEG,
  shape: number = 0.5,
): Rgb {
  const ambient = srgbHexToLinear(AMBIENT_FILL_COLOR)
  const sky = srgbHexToLinear(SKY_FILL_COLOR)
  const ground = srgbHexToLinear(SKY_FILL_GROUND_COLOR)
  const hemi = SKY_FILL_INTENSITY * skyFillDaylight(sunAltitudeDeg)
  return [0, 1, 2].map(
    (c) =>
      ambient[c] * AMBIENT_FILL_INTENSITY +
      (hemi * (sky[c] + ground[c])) / 2 +
      shape * WALL_SHAPE_FILL_INTENSITY * AMBIENT_FILL_INTENSITY,
  ) as Rgb
}

/** The same for an up-facing floor: ambient plus the hemisphere's sky colour alone. */
export function referenceFloorIrradiance(sunAltitudeDeg: number = SKY_SUN_ALTITUDE_DEG): Rgb {
  const ambient = srgbHexToLinear(AMBIENT_FILL_COLOR)
  const sky = srgbHexToLinear(SKY_FILL_COLOR)
  const hemi = SKY_FILL_INTENSITY * skyFillDaylight(sunAltitudeDeg)
  return [0, 1, 2].map((c) => ambient[c] * AMBIENT_FILL_INTENSITY + hemi * sky[c]) as Rgb
}

const srgbOf = (linear: number): number => parseInt(linearToSrgbHex([linear, linear, linear]).slice(1, 3), 16) / 255
const linearOf = (srgb: number): number => srgbHexToLinear('#' + Math.round(srgb * 255).toString(16).padStart(2, '0').repeat(3))[0]

/** sRGB 0–1 that a grey of sRGB `s` comes back as when the tone mapper receives `k` × its albedo. */
function greyOnScreen(s: number, k: number): number {
  const a = linearOf(s)
  return srgbOf(neutralToneMap([a * k, a * k, a * k], 1)[0])
}

/**
 * The white-wall screen gain K: the value of exposure × irradiance / π, on the reference wall,
 * that brings grey tones from sRGB 0.4 to 1.0 back closest to themselves (minimax of the relative
 * error) on BOTH kinds of wall — the one the wall shape fill faces and the one it does not, which
 * receive K × (their irradiance / the reference). Below 0.4 Neutral's toe takes its share whatever
 * K is, so those tones do not vote.
 */
export function solveWhiteScreenGain(): number {
  const tones = Array.from({ length: 25 }, (_, i) => 0.4 + i * 0.025)
  const ref = luminance(referenceWallIrradiance())
  const walls = [0, 1].map((shape) => luminance(referenceWallIrradiance(SKY_SUN_ALTITUDE_DEG, shape)) / ref)
  let best = 1
  let bestErr = Infinity
  for (let k = 0.9; k <= 1.5; k += 0.0005) {
    const err = Math.max(
      ...walls.flatMap((w) => tones.map((s) => Math.abs(greyOnScreen(s, k * w) / s - 1))),
    )
    if (err < bestErr) { bestErr = err; best = k }
  }
  return Math.round(best * 10000) / 10000
}

/** K — see the header. */
export const ROOM_WHITE_SCREEN_GAIN = solveWhiteScreenGain()

/** What every analytic room light (fills, wall shape fill, sun) is multiplied by — see the header, step 2. */
export const ROOM_LIGHT_GAIN =
  (ROOM_WHITE_SCREEN_GAIN * Math.PI) /
  (STUDIO_TONE_MAPPING_EXPOSURE * luminance(referenceWallIrradiance()))

// The editor used to display the linear scene with no exposure in its
// effects pass. Restore that mid-grey level with Neutral's 0.04 offset,
// leaving the sky, lamp emission and lights-off scene unchanged.
const previewGrey = 0.4
export const STUDIO_DAYLIGHT_GAIN = ROOM_LIGHT_GAIN *
  (previewGrey + 0.04) / (previewGrey * STUDIO_TONE_MAPPING_EXPOSURE)

/** The lamps' gain while the daylight rig is on — see the header, step 4. */
export const ROOM_DAYLIGHT_LAMP_GAIN = 0.33

/**
 * What the screen shows (sRGB 0–255) for a diffuse surface of this sRGB colour under the
 * calibrated rig, with `extraIrradiance` (already in light units, e.g. a lamp's) on top of the
 * fills. The pure-function model the calibration tests are written against.
 */
export function renderedSurfaceSrgb(
  srgb255: readonly [number, number, number],
  irradiance: LinearRgb = referenceWallIrradiance(),
  extraIrradiance: LinearRgb = [0, 0, 0],
  gain: number = ROOM_LIGHT_GAIN,
  exposure: number = STUDIO_TONE_MAPPING_EXPOSURE,
): Rgb {
  const albedo = srgbHexToLinear(
    '#' + srgb255.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''),
  )
  const radiance = [0, 1, 2].map(
    (c) => (albedo[c] * (irradiance[c] * gain + extraIrradiance[c])) / Math.PI,
  ) as unknown as LinearRgb
  return neutralToneMap(radiance, exposure).map(
    (v) => parseInt(linearToSrgbHex([v, v, v]).slice(1, 3), 16),
  ) as Rgb
}
