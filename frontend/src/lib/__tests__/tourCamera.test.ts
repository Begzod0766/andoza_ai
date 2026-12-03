// Spec 2026-12-02 (studio-qollanma-yangilash), camera section K2: before every step the tour checks
// the camera against the room's normal view, and a target must sit fully on screen.
import { describe, it, expect } from 'vitest'
import { cameraOffClean, settleMs, fitsOnScreen, CAMERA_SETTLE_MAX_MS, FIT_MARGIN_PX } from '@/lib/tourCamera'

const clean = { position: [4, 3, 5] as [number, number, number], target: [0, 1, 0] as [number, number, number] }

describe('cameraOffClean', () => {
  it('is false on the normal view and within 5% of the room diagonal', () => {
    expect(cameraOffClean(clean, clean, 6)).toBe(false)
    expect(cameraOffClean({ position: [4.2, 3, 5], target: [0, 1, 0] }, clean, 6)).toBe(false)
  })

  it('is true once the camera or what it looks at is more than 5% of the diagonal away', () => {
    expect(cameraOffClean({ position: [4.4, 3, 5], target: [0, 1, 0] }, clean, 6)).toBe(true)
    expect(cameraOffClean({ position: [4, 3, 5], target: [0, 1, 0.5] }, clean, 6)).toBe(true)
  })

  it('reads odd angles as off: from below, very close, a corner, behind a wall', () => {
    for (const position of [[4, -1, 5], [0.3, 1.2, 0.2], [-2, 2.6, -1.5], [0, 1.5, -6]] as [number, number, number][]) {
      expect(cameraOffClean({ position, target: [0, 1, 0] }, clean, 6), String(position)).toBe(true)
    }
  })

  it('treats a missing diagonal as a tiny room, not as "everything is clean"', () => {
    expect(cameraOffClean({ position: [4.4, 3, 5], target: [0, 1, 0] }, clean, 0)).toBe(true)
  })
})

describe('settleMs', () => {
  it('is 0 when there is nothing to travel and grows with the distance, capped', () => {
    expect(settleMs(0)).toBe(0)
    expect(settleMs(1)).toBeGreaterThan(0)
    expect(settleMs(5)).toBeGreaterThan(settleMs(1))
    expect(settleMs(1000)).toBe(CAMERA_SETTLE_MAX_MS)
  })
})

describe('fitsOnScreen', () => {
  const box = (left: number, top: number, width = 40, height = 40) => ({ left, top, width, height })
  it(`wants the whole box at least ${FIT_MARGIN_PX} px inside every edge`, () => {
    expect(fitsOnScreen(box(8, 8), 375, 812)).toBe(true)
    expect(fitsOnScreen(box(7, 100), 375, 812)).toBe(false)
    expect(fitsOnScreen(box(100, 7), 375, 812)).toBe(false)
    expect(fitsOnScreen(box(375 - 48, 100), 375, 812)).toBe(true)
    expect(fitsOnScreen(box(375 - 47, 100), 375, 812)).toBe(false)
    expect(fitsOnScreen(box(100, 812 - 47), 375, 812)).toBe(false)
  })
})
