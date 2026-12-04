/** 6b (spec 2026-12-04): a still of the free view keeps what the screen shows across. */
import { describe, it, expect } from 'vitest'
import { freeStillShape } from '../freeViewStill'
import { RENDER_ASPECTS } from '../roomCameras'

const hfov = (vfovDeg: number, aspect: number) =>
  (2 * Math.atan(Math.tan((vfovDeg * Math.PI) / 360) * aspect) * 180) / Math.PI

describe('freeStillShape', () => {
  it('an upright phone gives a 9:16 picture with the same width of room as the screen', () => {
    const s = freeStillShape(375, 700, 50)
    expect(s.aspect).toBe(RENDER_ASPECTS.find((a) => a.label === '9:16'))
    expect(hfov(s.verticalFovDeg, 9 / 16)).toBeCloseTo(hfov(50, 375 / 700), 5)
  })

  it('a wide screen gives 16:9', () => {
    expect(freeStillShape(1440, 800, 50).aspect.label).toBe('16:9')
  })
})
