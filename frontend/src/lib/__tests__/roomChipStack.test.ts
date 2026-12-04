/**
 * «Siljitish rejimi» (phone QA 2026-12-03, new finding): framed top-down, the small rooms' names —
 * Kabinet, Balkon, Xona — sat over each other, each at its own room's centre. The chips are now
 * stacked on screen: one that would cover another goes down below it.
 */
import { describe, it, expect } from 'vitest'
import { stackChips, applyChipStack, type ChipRect } from '../roomChipStack'

const chip = (id: string, left: number, top: number, width = 90, height = 26, first = false): ChipRect =>
  ({ id, left, top, width, height, first })
const overlap = (a: ChipRect, b: ChipRect, da: number, db: number) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top + da < b.top + db + b.height && b.top + db < a.top + da + a.height

describe('stackChips', () => {
  it('leaves chips that do not touch where they are', () => {
    expect(stackChips([chip('a', 0, 0), chip('b', 200, 0), chip('c', 0, 100)])).toEqual({ a: 0, b: 0, c: 0 })
  })

  it('moves the three overlapping names apart, so none covers another', () => {
    const rects = [chip('kabinet', 100, 300), chip('balkon', 130, 308), chip('xona', 120, 296)]
    const dy = stackChips(rects)
    for (const a of rects) for (const b of rects) {
      if (a !== b) expect(overlap(a, b, dy[a.id], dy[b.id]), `${a.id}/${b.id}`).toBe(false)
    }
  })

  it('keeps the open room\'s own name in place and moves the others', () => {
    const dy = stackChips([chip('sib', 100, 300), chip('active', 110, 305, 90, 26, true)])
    expect(dy.active).toBe(0)
    expect(dy.sib).toBeGreaterThan(0)
  })
})

describe('applyChipStack', () => {
  it('shifts the elements, measuring each from where it stands unshifted', () => {
    const els = ['a', 'b'].map((id) => {
      const el = document.createElement('div')
      el.dataset.roomChip = id
      return el
    })
    const at: Record<string, ChipRect> = { a: chip('a', 0, 0), b: chip('b', 10, 5) }
    const rectOf = (el: HTMLElement) => {
      const r = at[el.dataset.roomChip!]
      // What the browser reports includes the shift already applied.
      const shifted = Number(el.dataset.chipDy ?? 0)
      return { left: r.left, top: r.top + shifted, width: r.width, height: r.height }
    }
    applyChipStack(els, rectOf)
    const first = els.map((e) => e.style.transform)
    applyChipStack(els, rectOf)
    // Stable: measuring again does not push them further.
    expect(els.map((e) => e.style.transform)).toEqual(first)
    expect(els[0].style.transform).toBe('')
    expect(els[1].style.transform).toMatch(/translateY\(\d+px\)/)
  })
})
