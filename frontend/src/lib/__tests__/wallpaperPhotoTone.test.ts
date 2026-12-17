import { describe, expect, it } from 'vitest'
import {
  referenceWallIrradiance,
  renderedWallLinear,
  solveWallpaperPhotoGain,
  WALLPAPER_PHOTO_GAIN,
} from '../wallpaperPhotoTone'
import { srgbHexToLinear } from '../moonriseSky'
import { SKY_SUN_ALTITUDE_DEG } from '../skyPinnedSun'

const encode = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255
const hex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
/** Rec.709 luma of an sRGB triple, 0–255. */
const luma = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

function onWall(photo: [number, number, number], gain: readonly number[] = [1, 1, 1]) {
  const lin = srgbHexToLinear(hex(...photo))
  return renderedWallLinear([lin[0] * gain[0], lin[1] * gain[1], lin[2] * gain[2]]).map(encode)
}

/** The four papers the owner reported, photo means measured from prod 2026-12-17. */
const PAPERS: Record<string, [number, number, number]> = {
  Jakon: [135.1, 137.9, 136.8],
  Jahon: [153.8, 153.9, 149.9],
  Begi: [164.8, 169.7, 171.1],
  Elpe: [172.8, 176.8, 176.6],
}
/** What the studio drew for them before the fix (canvas pixels, 375x812). */
const MEASURED_BEFORE: Record<string, [number, number, number]> = {
  Jakon: [89, 91.8, 91.6],
  Jahon: [108.2, 108.4, 105.3],
  Begi: [119.4, 123.7, 125.4],
  Elpe: [126.3, 130.1, 130.6],
}

describe('the model of a wall the sun does not reach', () => {
  it('reproduces what the studio actually drew, so its fix can be trusted', () => {
    for (const name of Object.keys(PAPERS)) {
      const predicted = luma(onWall(PAPERS[name]))
      expect(Math.abs(predicted - luma(MEASURED_BEFORE[name]))).toBeLessThan(5)
    }
  })

  it('shows the bug: without a gain every paper loses over a quarter of its brightness', () => {
    for (const name of Object.keys(PAPERS)) {
      expect(luma(onWall(PAPERS[name])) / luma(PAPERS[name])).toBeLessThan(0.76)
    }
  })

  it('is lit by the fills at the pinned sun, ambient plus half the hemisphere', () => {
    const e = referenceWallIrradiance(SKY_SUN_ALTITUDE_DEG)
    for (const c of e) expect(c).toBeGreaterThan(1.1)
    for (const c of e) expect(c).toBeLessThan(1.2)
  })
})

describe('WALLPAPER_PHOTO_GAIN', () => {
  it('brings each reported paper within 10 % of its photo', () => {
    for (const name of Object.keys(PAPERS)) {
      const ratio = luma(onWall(PAPERS[name], WALLPAPER_PHOTO_GAIN)) / luma(PAPERS[name])
      expect(ratio).toBeGreaterThan(0.9)
      expect(ratio).toBeLessThan(1.1)
    }
  })

  it('keeps a grey photo grey: no channel drifts more than 2 units', () => {
    const out = onWall([150, 150, 150], WALLPAPER_PHOTO_GAIN)
    expect(Math.max(...out) - Math.min(...out)).toBeLessThan(2)
  })

  it('is a brightening of about 1.9x, slightly warm to undo the cool sky fill', () => {
    const [r, g, b] = WALLPAPER_PHOTO_GAIN
    for (const c of [r, g, b]) {
      expect(c).toBeGreaterThan(1.6)
      expect(c).toBeLessThan(2.2)
    }
    expect(r).toBeGreaterThan(b)
  })

  it('is what the solver gives for the live light rig', () => {
    expect([...WALLPAPER_PHOTO_GAIN]).toEqual(solveWallpaperPhotoGain())
  })
})
