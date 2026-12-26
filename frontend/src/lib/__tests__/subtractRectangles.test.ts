import { describe, expect, it } from 'vitest'
import { subtractRectangles } from '../subtractRectangles'

const wall = { x0: 0, x1: 5110, y0: 0, y1: 4460 }
const door = { x0: 3930, x1: 5090, y0: 0, y1: 2000 }
const window = { x0: 2780, x1: 4180, y0: 2440, y1: 3340 }

describe('subtractRectangles', () => {
  it('leaves both apertures clear when the window is dragged over the door', () => {
    const pieces = subtractRectangles(wall, [window, door])
    const countAt = (x: number, y: number) => pieces.filter(
      (piece) => piece.x0 < x && x < piece.x1 && piece.y0 < y && y < piece.y1,
    ).length

    expect(countAt(4050, 1000)).toBe(0)
    expect(countAt(4050, 2900)).toBe(0)
    expect(countAt(4050, 2200)).toBe(1)
    expect(countAt(3800, 1000)).toBe(1)
    expect(countAt(4300, 2900)).toBe(1)
    expect(pieces.reduce((area, p) => area + (p.x1 - p.x0) * (p.y1 - p.y0), 0))
      .toBe(5110 * 4460 - 1160 * 2000 - 1400 * 900)
  })
})
