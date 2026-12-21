/** Phone QA 2026-12-21 F2: the towel rail's card opened over the rail. It goes beside it now, inside the view. */
import { describe, expect, it } from 'vitest'
import { fixtureCardPlace } from './fixtureCardPlace'

const view = { left: 0, top: 60, right: 375, bottom: 812 }
const card = { w: 170, h: 120 }
const overlaps = (a: { left: number; top: number; right: number; bottom: number }, b: typeof a) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const boxOf = (p: { left: number; top: number }) => ({ left: p.left, top: p.top, right: p.left + card.w, bottom: p.top + card.h })

describe('fixtureCardPlace', () => {
  it('over the piece, centred on it, a gap clear: the mobile QA case (a small rail mid-screen)', () => {
    const piece = { left: 110, top: 360, right: 150, bottom: 410 }
    const p = fixtureCardPlace({ piece, card, view })
    expect(p.side).toBe('above')
    expect(p.top + card.h).toBe(piece.top - 12)
    expect(p.left).toBe(130 - card.w / 2)
    expect(overlaps(boxOf(p), piece)).toBe(false)
  })

  it('kept off the screen edge: a rail by the left edge has its card pushed in, not cut', () => {
    const piece = { left: 0, top: 400, right: 30, bottom: 460 }
    const p = fixtureCardPlace({ piece, card, view })
    expect(p.left).toBe(8)
    expect(overlaps(boxOf(p), piece)).toBe(false)
  })

  it('under the piece when there is no room over it (under the top tools)', () => {
    const piece = { left: 150, top: 90, right: 200, bottom: 170 }
    const p = fixtureCardPlace({ piece, card, view })
    expect(p.side).toBe('below')
    expect(p.top).toBe(182)
    expect(overlaps(boxOf(p), piece)).toBe(false)
  })

  it('beside it when it fills the height of the view', () => {
    const piece = { left: 20, top: 80, right: 150, bottom: 800 }
    const p = fixtureCardPlace({ piece, card, view })
    expect(p.side).toBe('right')
    expect(p.left).toBe(162)
    expect(overlaps(boxOf(p), piece)).toBe(false)
  })

  it('a piece filling the whole view: over it, inside the view', () => {
    const piece = { left: -50, top: 0, right: 420, bottom: 900 }
    const p = fixtureCardPlace({ piece, card, view })
    expect(p).toEqual({ side: 'above', left: 100, top: 68 })
  })
})
