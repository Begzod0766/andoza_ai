/**
 * Where a surface ring (SurfaceRadialMenu) is centred: at the tap, moved in from the screen's edges so
 * every button — label and all — is inside. Prod QA #453: on the left wall of a 375 pt phone the ring's
 * «Boshqalar» sat against the edge and its label was cut («oshqa-lar»).
 */
import { describe, expect, it } from 'vitest'
import { ringAnchor, RING_EDGE_MARGIN } from '@/lib/ringAnchor'

const R = 82, BTN = 56
const fan = (degs: number[], scale = 1) => degs.map((deg) => ({ deg, scale }))
/** Five buttons over ±75° — the unscrolled ring of a bathroom wall (Kafel, Rang, Santexnika, Elektr, Boshqalar). */
const five = fan([-165, -127.5, -90, -52.5, -15])

function leftmost(ax: number, slots: { deg: number; scale: number }[]) {
  return Math.min(...slots.map((s) => ax + R * Math.cos((s.deg * Math.PI) / 180) - (BTN * s.scale) / 2))
}
function rightmost(ax: number, slots: { deg: number; scale: number }[]) {
  return Math.max(...slots.map((s) => ax + R * Math.cos((s.deg * Math.PI) / 180) + (BTN * s.scale) / 2))
}

describe('ringAnchor', () => {
  it('a tap at the left edge: every button keeps the margin from the edge', () => {
    const { ax } = ringAnchor({ x: 5, y: 400, vw: 375, vh: 812, radius: R, btn: BTN, slots: five })
    expect(leftmost(ax, five)).toBeGreaterThanOrEqual(RING_EDGE_MARGIN - 1e-9)
  })

  it('a tap at the right edge, likewise', () => {
    const { ax } = ringAnchor({ x: 370, y: 400, vw: 375, vh: 812, radius: R, btn: BTN, slots: five })
    expect(rightmost(ax, five)).toBeLessThanOrEqual(375 - RING_EDGE_MARGIN + 1e-9)
  })

  it('the faded, smaller end buttons of a scrolling ring are measured at their size', () => {
    const scrolled = [...fan([-170, -10], 0.66), ...fan([-130, -90, -50])]
    const { ax } = ringAnchor({ x: 0, y: 400, vw: 375, vh: 812, radius: R, btn: BTN, slots: scrolled })
    expect(leftmost(ax, scrolled)).toBeGreaterThanOrEqual(RING_EDGE_MARGIN - 1e-9)
  })

  it('a tap well inside is left where it is', () => {
    expect(ringAnchor({ x: 190, y: 400, vw: 375, vh: 812, radius: R, btn: BTN, slots: five })).toEqual({ ax: 190, ay: 400 })
  })

  it('keeps the room for the arc above and the title below, as before', () => {
    expect(ringAnchor({ x: 190, y: 10, vw: 375, vh: 812, radius: R, btn: BTN, slots: five }).ay).toBe(R + BTN + 24)
    expect(ringAnchor({ x: 190, y: 900, vw: 375, vh: 812, radius: R, btn: BTN, slots: five }).ay).toBe(812 - BTN)
  })

  it('no buttons: centred like a single top button', () => {
    const { ax } = ringAnchor({ x: 0, y: 400, vw: 375, vh: 812, radius: R, btn: BTN, slots: [] })
    expect(ax).toBe(BTN / 2 + RING_EDGE_MARGIN)
  })
})
