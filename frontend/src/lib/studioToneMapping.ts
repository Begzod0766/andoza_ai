/**
 * How every Studio-like view of a room turns light into screen colour: the Studio canvas, the
 * shared room page and the walkthrough all read these two constants, so they cannot drift apart
 * again (they had: ACES 1.15, ACES 1.15 and ACES 1.1).
 *
 * Khronos PBR Neutral, not ACES Filmic (design 2026-12-18, owner's choice «colours as in the
 * shop»). ACES is a film look: it darkens and saturates the mid-tones and rolls whites off early,
 * so #FFFFFF paint read as 187/255 and a shop wallpaper 30 % darker than its photo. Neutral is a
 * straight line (minus a 0.04 offset) from about 0.08 up to 0.76 and only then compresses, without
 * clipping and without a hue shift — it was made for showing products at their true colour.
 *
 * The exposure is not the material calibration (that is `ROOM_LIGHT_GAIN` in lib/roomLightRig).
 * It is chosen so that Neutral matches the old ACES at 1.15 through the shadows and mid-tones:
 *
 *   linear in   ACES @1.15   Neutral @1.5
 *   0.05        0.040        0.035
 *   0.10        0.116        0.110
 *   0.20        0.285        0.260
 *   0.36        0.490        0.500
 *
 * so everything the light rig does not light — the moonrise backdrop and its fog, the environment
 * map's sheen, emissive bulbs, the lights-off night mode — looks as it did, and every judgement
 * about those already written down (lib/moonriseSky) still holds. Above ~0.5 Neutral is brighter
 * than ACES on purpose: that is ACES's early shoulder, the greyed whites this change removes.
 */
import { NeutralToneMapping, type ToneMapping } from 'three'

export const STUDIO_TONE_MAPPING: ToneMapping = NeutralToneMapping

/** `toneMappingExposure` for every Studio-like canvas — see the table above. */
export const STUDIO_TONE_MAPPING_EXPOSURE = 1.5

/** What the Studio ran before (ACESFilmic at this exposure); kept for the comparison tests. */
export const LEGACY_ACES_EXPOSURE = 1.15

/**
 * three's NeutralToneMapping (three 0.165, tonemapping_pars_fragment.glsl), in TypeScript — there
 * is no WebGL in CI, and without it the calibration in lib/roomLightRig would be an opinion.
 * Linear in, linear out, 0–1.
 */
export function neutralToneMap(
  rgb: readonly [number, number, number],
  exposure: number = STUDIO_TONE_MAPPING_EXPOSURE,
): [number, number, number] {
  const START = 0.8 - 0.04
  const DESATURATION = 0.15
  let c = rgb.map((v) => v * exposure) as [number, number, number]
  const x = Math.min(c[0], c[1], c[2])
  const offset = x < 0.08 ? x - 6.25 * x * x : 0.04
  c = c.map((v) => v - offset) as [number, number, number]
  const peak = Math.max(c[0], c[1], c[2])
  if (peak < START) return c
  const d = 1 - START
  const newPeak = 1 - (d * d) / (peak + d - START)
  c = c.map((v) => (v * newPeak) / peak) as [number, number, number]
  const g = 1 - 1 / (DESATURATION * (peak - newPeak) + 1)
  return c.map((v) => v * (1 - g) + newPeak * g) as [number, number, number]
}
