/**
 * Why a shop wallpaper's photo needs a gain before it goes on a wall.
 *
 * A seller's upload is a PHOTO of the paper: its pixels are what the paper
 * looks like, already lit. The studio used it as the paper's albedo and lit it
 * a second time, and the room's light is not "one": on a wall the sun does not
 * reach (most of what the camera sees) the whole of it is the two fills —
 * ambient 1.0 plus the sky fill's 0.35 at its 0.55 floor — and three's Lambert
 * BRDF divides that by PI. So the wall reflected 0.36 of its albedo, and
 * ACESFilmic at exposure 1.15 then pulled the mid-tones down further.
 *
 * Measured 2026-12-17 with the studio's own Wall, SceneLighting, MoonriseSky
 * and tone mapping at 375x812 (canvas pixels, the wall's middle):
 *
 *   paper   photo mean (sRGB)   on the wall   change
 *   Jakon   135 / 138 / 137      89 /  92 /  92   -34 %
 *   Jahon   154 / 154 / 150     108 / 108 / 105   -30 %
 *   Begi    165 / 170 / 171     119 / 124 / 125   -27 %
 *   Elpe    173 / 177 / 177     126 / 130 / 131   -26 %
 *
 * Jahon's and Elpe's are, to the unit, the owner's phone screenshots of the
 * same papers. A white #FFFFFF paint wall comes out at 187 in the same room;
 * the clock makes no difference, because the sun is pinned to the sky's moon
 * (lib/skyPinnedSun) and the fills follow that altitude, not the hour.
 *
 * The fix is to give the photo back what lighting it again takes away: a gain
 * on the material's colour, worked out here from the very numbers the room is
 * lit and tone-mapped with, so that on that reference wall a mid-grey photo
 * pixel comes back as itself. It is per channel because the sky fill is cool
 * and ACES mixes channels: the same solve takes out the blue-grey cast too.
 *
 * Only photos get it. A paint colour is a chosen colour the user can correct by
 * eye, and a tile has its own glazed material; neither is touched.
 */
import {
  acesFilmicToneMap,
  srgbHexToLinear,
  STUDIO_TONE_MAPPING_EXPOSURE,
  type LinearRgb,
} from './moonriseSky'
import {
  AMBIENT_FILL_COLOR,
  AMBIENT_FILL_INTENSITY,
  SKY_FILL_COLOR,
  SKY_FILL_GROUND_COLOR,
  SKY_FILL_INTENSITY,
  skyFillDaylight,
} from './roomLightRig'
import { SKY_SUN_ALTITUDE_DEG } from './skyPinnedSun'

type Rgb = [number, number, number]

/**
 * The photo tone the gain is solved at, sRGB 0–1: the middle of the shop
 * papers measured above (0.53–0.69). ACES is close to a straight line through
 * these tones, so one gain fits them all to a few percent.
 */
export const WALLPAPER_PHOTO_ANCHOR_SRGB = 0.6

/**
 * The irradiance on a vertical wall from the two fills, in the units three's
 * Lambert term divides by PI. A hemisphere light lights a wall (normal at 90°
 * to its axis) with the plain average of its two colours.
 */
export function referenceWallIrradiance(
  sunAltitudeDeg: number = SKY_SUN_ALTITUDE_DEG,
): Rgb {
  const ambient = srgbHexToLinear(AMBIENT_FILL_COLOR)
  const sky = srgbHexToLinear(SKY_FILL_COLOR)
  const ground = srgbHexToLinear(SKY_FILL_GROUND_COLOR)
  const hemi = SKY_FILL_INTENSITY * skyFillDaylight(sunAltitudeDeg)
  return [0, 1, 2].map(
    (c) => ambient[c] * AMBIENT_FILL_INTENSITY + hemi * (sky[c] + ground[c]) / 2,
  ) as Rgb
}

/** What the screen shows (linear, 0–1) for a wall of this albedo under that light. */
export function renderedWallLinear(
  albedo: LinearRgb,
  irradiance: LinearRgb = referenceWallIrradiance(),
  exposure: number = STUDIO_TONE_MAPPING_EXPOSURE,
): Rgb {
  return acesFilmicToneMap(
    [0, 1, 2].map((c) => (albedo[c] * irradiance[c]) / Math.PI) as unknown as LinearRgb,
    exposure,
  )
}

/**
 * The per-channel colour multiplier that makes a neutral photo pixel at
 * `anchorSrgb` render as itself on the reference wall. A fixed-point solve:
 * each pass scales a channel by how far its output fell short.
 */
export function solveWallpaperPhotoGain(
  anchorSrgb: number = WALLPAPER_PHOTO_ANCHOR_SRGB,
  irradiance: LinearRgb = referenceWallIrradiance(),
  exposure: number = STUDIO_TONE_MAPPING_EXPOSURE,
): Rgb {
  const a = srgbHexToLinear(
    '#' + Math.round(anchorSrgb * 255).toString(16).padStart(2, '0').repeat(3),
  )
  let gain: Rgb = [1, 1, 1]
  for (let i = 0; i < 40; i++) {
    const out = renderedWallLinear(
      [0, 1, 2].map((c) => a[c] * gain[c]) as unknown as LinearRgb,
      irradiance,
      exposure,
    )
    gain = gain.map((g, c) => g * (a[c] / out[c])) as Rgb
  }
  return gain
}

/** The multiplier every shop wallpaper's material wears (linear RGB, above 1). */
export const WALLPAPER_PHOTO_GAIN: Readonly<Rgb> = solveWallpaperPhotoGain()
