/** The phone's framing (spec 2026-12-01): the free view draws the room lower and bigger. */
import { describe, it, expect } from 'vitest'
import { PerspectiveCamera } from 'three'
import { ownOpeningProjection, phoneViewOffset, PHONE_ZOOM, PHONE_SHIFT, applyPhoneFraming } from '../PhoneFraming'

describe('phoneViewOffset', () => {
  it('zooms in, keeping the canvas shape', () => {
    const o = phoneViewOffset(400, 800)
    expect(400 / o.w).toBeCloseTo(PHONE_ZOOM, 5)
    expect(o.w / o.h).toBeCloseTo(400 / 800, 5)
    // centred across
    expect(o.x).toBeCloseTo((400 - o.w) / 2, 5)
  })

  it('draws the middle of the view lower: into the thumb\'s half of the screen', () => {
    const o = phoneViewOffset(390, 844)
    // Where the full image's middle row lands on the screen.
    const middle = (844 / 2 - o.y) * (844 / o.h)
    expect(middle).toBeGreaterThan(844 * 0.55)
    expect(middle).toBeLessThan(844 * 0.7)
    expect(PHONE_SHIFT).toBeGreaterThan(0)
  })
})

describe('applyPhoneFraming', () => {
  it('sets the offset while active and clears it otherwise', () => {
    const cam = new PerspectiveCamera(50, 0.5, 0.1, 60)
    const plain = cam.projectionMatrix.clone()
    applyPhoneFraming(cam, true, 400, 800)
    expect(cam.view?.enabled).toBe(true)
    expect(cam.projectionMatrix.equals(plain)).toBe(false)
    applyPhoneFraming(cam, false, 400, 800)
    expect(cam.view?.enabled ?? false).toBe(false)
    expect(cam.projectionMatrix.equals(plain)).toBe(true)
  })
  it('a zero-size canvas leaves the camera alone', () => {
    const cam = new PerspectiveCamera(50, 0.5, 0.1, 60)
    applyPhoneFraming(cam, true, 0, 0)
    expect(cam.view?.enabled ?? false).toBe(false)
  })
})

it('reserves the projection during an edit and restores the current viewport on close', () => {
  const camera = new PerspectiveCamera(50, 1710 / 952, 0.1, 60)
  applyPhoneFraming(camera, true, 1710, 952)
  const release = ownOpeningProjection(camera, () => camera.setViewOffset(375, 812, 0, 144, 375, 812))
  applyPhoneFraming(camera, false, 1710, 952)
  applyPhoneFraming(camera, true, 375, 812)
  expect(camera.view?.offsetY).toBe(144)
  release(375, 812)
  expect(camera.aspect).toBeCloseTo(375 / 812)
  expect(camera.view?.offsetY).toBeCloseTo(phoneViewOffset(375, 812).y)
})
