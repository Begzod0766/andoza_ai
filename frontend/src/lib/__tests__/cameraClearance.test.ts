/**
 * QA J4 (2026-12-03): a chandelier hung right in front of the camera filled
 * the whole screen and took every tap, so the view could not be turned, zoomed
 * or reset — only a long-press delete got the room back.
 */
import { describe, it, expect } from 'vitest'
import { blocksCamera, CAMERA_CLEARANCE_M, fixtureRadiusM } from '../cameraClearance'

describe('blocksCamera', () => {
  const chandelier = { w: 0.7, d: 0.7, h: 0.55 }
  const r = fixtureRadiusM(chandelier)

  it('is true when the camera is inside the fixture', () => {
    expect(blocksCamera({ x: 0, y: 2, z: 0 }, { x: 0, y: 2, z: 0 }, r)).toBe(true)
  })

  it('is true when the camera is just outside its outline', () => {
    expect(blocksCamera({ x: r + CAMERA_CLEARANCE_M - 0.01, y: 2, z: 0 }, { x: 0, y: 2, z: 0 }, r)).toBe(true)
  })

  it('is false from an ordinary distance across the room', () => {
    expect(blocksCamera({ x: -2.6, y: 2.8, z: -2.1 }, { x: 0, y: 2, z: 0 }, r)).toBe(false)
    expect(blocksCamera({ x: r + CAMERA_CLEARANCE_M + 0.01, y: 2, z: 0 }, { x: 0, y: 2, z: 0 }, r)).toBe(false)
  })

  it('sizes the outline from the fixture’s own box', () => {
    expect(fixtureRadiusM({ w: 0.6, d: 0.8, h: 0 })).toBeCloseTo(0.5)
  })
})
