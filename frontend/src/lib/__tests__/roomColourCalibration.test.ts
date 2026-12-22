/**
 * The Studio's global colour calibration (design 2026-12-18): Neutral tone mapping plus one gain
 * on the room's light, so a material shows on screen at its own colour. These replace #585's
 * per-wallpaper gain tests — the same four papers, now held by the global fix alone.
 */
import { describe, expect, it } from 'vitest'
import { NeutralToneMapping } from 'three'
import {
  ROOM_DAYLIGHT_LAMP_GAIN,
  ROOM_LIGHT_GAIN,
  ROOM_WHITE_SCREEN_GAIN,
  STUDIO_DAYLIGHT_GAIN,
  luminance,
  referenceFloorIrradiance,
  referenceWallIrradiance,
  renderedSurfaceSrgb,
  solveWhiteScreenGain,
} from '../roomLightRig'
import {
  LEGACY_ACES_EXPOSURE,
  STUDIO_TONE_MAPPING,
  STUDIO_TONE_MAPPING_EXPOSURE,
  neutralToneMap,
} from '../studioToneMapping'
import { acesFilmicToneMap } from '../moonriseSky'
import { SKY_SUN_ALTITUDE_DEG } from '../skyPinnedSun'

type Rgb = [number, number, number]
/** Rec.709 luma of an sRGB triple, 0–255. */
const luma = ([r, g, b]: readonly number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
/** Hue angle of an sRGB triple, degrees. */
function hue([r, g, b]: readonly number[]): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  if (d === 0) return 0
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h * 60 + 360) % 360
}
const ratio = (screen: readonly number[], source: readonly number[]) => luma(screen) / luma(source)

/** The four shop papers the owner reported (#585), photo means measured from prod. */
const PAPERS: Record<string, Rgb> = {
  Jakon: [135.1, 137.9, 136.8],
  Jahon: [153.8, 153.9, 149.9],
  Begi: [164.8, 169.7, 171.1],
  Elpe: [172.8, 176.8, 176.6],
}

describe('neutralToneMap', () => {
  it('is three\'s NeutralToneMapping, the one every Studio canvas uses', () => {
    expect(STUDIO_TONE_MAPPING).toBe(NeutralToneMapping)
  })

  it('reproduces the GLSL: black, the toe, the straight part and the shoulder', () => {
    expect(neutralToneMap([0, 0, 0], 1)).toEqual([0, 0, 0])
    // Toe: x < 0.08 loses x − 6.25x².
    expect(neutralToneMap([0.05, 0.05, 0.05], 1)[0]).toBeCloseTo(6.25 * 0.05 * 0.05, 6)
    // Straight part: x − 0.04.
    expect(neutralToneMap([0.5, 0.5, 0.5], 1)[0]).toBeCloseTo(0.46, 6)
    // Shoulder: compresses, never clips, never passes 1.
    const hot = neutralToneMap([2, 2, 2], 1)[0]
    expect(hot).toBeGreaterThan(0.9)
    expect(hot).toBeLessThan(1)
  })

  it('never falls as the input rises', () => {
    let prev = -1
    for (let v = 0; v < 10; v += 0.01) {
      const out = neutralToneMap([v, v, v], 1)[0]
      expect(out).toBeGreaterThanOrEqual(prev - 1e-12)
      prev = out
    }
  })
})

describe('STUDIO_TONE_MAPPING_EXPOSURE', () => {
  it('matches the old ACES at 1.15 through the shadows and mid-tones, so sky, env and emissives keep their look', () => {
    for (let x = 0.05; x <= 0.4; x += 0.01) {
      const aces = acesFilmicToneMap([x, x, x], LEGACY_ACES_EXPOSURE)[1]
      const neutral = neutralToneMap([x, x, x], STUDIO_TONE_MAPPING_EXPOSURE)[1]
      expect(Math.abs(neutral - aces)).toBeLessThan(0.03)
    }
  })
})

describe('the room light calibration', () => {
  it('lights a wall the pinned sun does not reach with ambient, half the hemisphere and half the shape fill, near neutral', () => {
    const e = referenceWallIrradiance(SKY_SUN_ALTITUDE_DEG)
    for (const c of e) expect(c).toBeGreaterThan(1.25)
    for (const c of e) expect(c).toBeLessThan(1.35)
    // The cool sky and warm ground mix to within ~1 % of white on a wall: no hue cast to correct.
    expect(Math.max(...e) / Math.min(...e)).toBeLessThan(1.02)
  })

  it('solves the white-wall screen gain K and derives the light gain from it', () => {
    expect(ROOM_WHITE_SCREEN_GAIN).toBe(solveWhiteScreenGain())
    expect(ROOM_WHITE_SCREEN_GAIN).toBeGreaterThan(1.1)
    expect(ROOM_WHITE_SCREEN_GAIN).toBeLessThan(1.25)
    // exposure × gain × E_wall / π = K
    const k = (STUDIO_TONE_MAPPING_EXPOSURE * ROOM_LIGHT_GAIN * luminance(referenceWallIrradiance())) / Math.PI
    expect(k).toBeCloseTo(ROOM_WHITE_SCREEN_GAIN, 10)
    expect(ROOM_LIGHT_GAIN).toBeCloseTo(1.95, 1)
  })

  it('brings each reported shop paper within 10 % of its photo, with no gain of its own, on either wall', () => {
    for (const name of Object.keys(PAPERS)) {
      for (const shape of [0, 1]) {
        const r = ratio(renderedSurfaceSrgb(PAPERS[name], referenceWallIrradiance(undefined, shape)), PAPERS[name])
        expect(r, `${name} ${shape}`).toBeGreaterThan(0.9)
        expect(r, `${name} ${shape}`).toBeLessThan(1.1)
      }
    }
  })

  it('tells neighbouring walls apart by light, as the old 0.92 / 0.82 colour factors did', () => {
    const lit = luminance(referenceWallIrradiance(undefined, 1))
    const unlit = luminance(referenceWallIrradiance(undefined, 0))
    // (0.92 / 0.82) in sRGB was ~1.3 in linear; the light gives most of that.
    expect(lit / unlit).toBeGreaterThan(1.2)
    expect(lit / unlit).toBeLessThan(1.35)
    // ...and still shows grey paint within 10 % on both.
    for (const shape of [0, 1]) {
      const r = ratio(renderedSurfaceSrgb([128, 128, 128], referenceWallIrradiance(undefined, shape)), [128, 128, 128])
      expect(Math.abs(r - 1)).toBeLessThan(0.1)
    }
  })

  it('shows #FFFFFF paint as white, not the 178–187 grey it was', () => {
    const white = renderedSurfaceSrgb([255, 255, 255])
    for (const c of white) expect(c).toBeGreaterThanOrEqual(240)
    for (const c of white) expect(c).toBeLessThan(255) // compressed by the shoulder, not clipped
  })

  it('keeps mid-grey and saturated paints near 10 % and on their hue', () => {
    // On the reference (average) wall. A saturated red's luma is mostly its small green channel,
    // which sits in Neutral's toe: #C0392B comes back ~10 % darker here, and ~17 % on the wall the
    // shape fill does not face — the one case past the target, reported in the PR.
    for (const src of [[128, 128, 128], [192, 57, 43], [41, 128, 185], [39, 174, 96]] as Rgb[]) {
      const out = renderedSurfaceSrgb(src)
      expect(ratio(out, src), String(src)).toBeGreaterThan(0.89)
      expect(ratio(out, src), String(src)).toBeLessThan(1.1)
      if (src[0] !== src[1]) {
        const dh = Math.abs(hue(out) - hue(src))
        expect(Math.min(dh, 360 - dh), String(src)).toBeLessThan(5)
      }
    }
  })

  it('leaves white headroom: a sunlit or lamp-lit white keeps a gradient instead of clipping', () => {
    const shade = luma(renderedSurfaceSrgb([255, 255, 255]))
    const lit = luma(renderedSurfaceSrgb([255, 255, 255], referenceWallIrradiance(), [1, 1, 1]))
    const hot = luma(renderedSurfaceSrgb([255, 255, 255], referenceWallIrradiance(), [3, 3, 3]))
    expect(lit).toBeGreaterThan(shade)
    expect(hot).toBeGreaterThan(lit)
    expect(hot).toBeLessThan(255)
  })

  it('shows the floor at its own colour too, the default lamps included', () => {
    // The default array's lamp irradiance at the middle of a 3 × 4 m floor (see
    // defaultRoomLights.test: 1.9) and in a corner (0.56), scaled by the daylight lamp gain.
    const FLOOR_PHOTO: Rgb = [158.4, 132.5, 107.4] // shop floor «Yog'och 09-8», photo mean
    const floor = referenceFloorIrradiance()
    const lamp = (e: number): Rgb => [e * ROOM_DAYLIGHT_LAMP_GAIN, e * ROOM_DAYLIGHT_LAMP_GAIN, e * ROOM_DAYLIGHT_LAMP_GAIN]
    const middle = ratio(renderedSurfaceSrgb(FLOOR_PHOTO, floor, lamp(1.9)), FLOOR_PHOTO)
    const corner = ratio(renderedSurfaceSrgb(FLOOR_PHOTO, floor, lamp(0.56)), FLOOR_PHOTO)
    expect(middle).toBeLessThanOrEqual(1.105)
    expect(corner).toBeLessThan(1.05)
    expect(corner).toBeGreaterThan(0.95)
    // ...and the pool still shows: the middle stays visibly brighter than the corner.
    expect(middle - corner).toBeGreaterThan(0.05)
  })
})

describe('Studio daylight preview', () => {
  it('keeps light wallpaper detail and leaves headroom on white furniture', () => {
    for (const shape of [0, 1]) {
      const wall = referenceWallIrradiance(SKY_SUN_ALTITUDE_DEG, shape)
      const shade = (v: number) => luma(renderedSurfaceSrgb([v, v, v], wall, undefined, STUDIO_DAYLIGHT_GAIN))
      expect(shade(245) - shade(220)).toBeGreaterThan(12)
      expect(shade(255)).toBeLessThan(245)
      expect(shade(255)).toBeGreaterThan(210)
    }
  })
})
