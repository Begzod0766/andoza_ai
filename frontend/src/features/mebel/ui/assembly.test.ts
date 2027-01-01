import { describe, it, expect } from 'vitest'
import { assemblyViews, spread, type AssemblyView } from './assembly'
import { computeProject, EMPTY_PRICE_BOOK, newCabinet, newProject, type CabinetSpec } from '@/features/mebel/engine'

function cabinet(type: CabinetSpec['type'], over: Partial<CabinetSpec> = {}, label = 'M1') {
  const p = newProject('x')
  p.cabinets = [{ ...newCabinet(label, 0, type), id: 'c1', ...over }]
  const r = computeProject(p, EMPTY_PRICE_BOOK, {})
  expect(r.errors).toEqual([])
  return r.parts
}
const CASES = {
  base: cabinet('base'),
  'two doors': cabinet('base', { width: 900, shelves: 4 }),
  'four drawers': cabinet('base', { drawers: 4 }),
  'narrow, four drawers': cabinet('base', { width: 200, drawers: 4, height: 900 }),
  wall: cabinet('wall', { depth: 200, width: 1200, shelves: 3 }),
  'tall, eight shelves': cabinet('tall', { height: 2400, shelves: 8 }),
  'narrow and tall': cabinet('tall', { height: 2400, width: 150, depth: 300, shelves: 8 }, 'M10'),
}

/** The letters' box of an id, a little smaller than it is allowed. */
const letters = (font: number) => (t: AssemblyView['tags'][number]) => {
  const w = t.id.length * 0.6 * font
  return { id: t.id, x: t.anchor === 'start' ? t.x : t.anchor === 'end' ? t.x - w : t.x - w / 2, y: t.y - font / 2, w, h: font }
}

describe.each(Object.entries(CASES))('assembly drawing: %s', (_, parts) => {
  it.each([['screen', false], ['paper', true]] as const)('%s: every part has its id once, in one of the views, and points at it', (_, print) => {
    const { views } = assemblyViews(parts, print)
    expect(views.flatMap(v => v.tags.map(t => t.id)).sort()).toEqual(parts.map(p => p.id).sort())
    for (const v of views) for (const t of v.tags) {
      const b = v.boxes.find(x => x.id === t.id)!
      const [x, y] = t.line ? t.line[t.line.length - 1] : [t.x, t.y]
      expect(x).toBeGreaterThanOrEqual(b.x - 0.01)
      expect(x).toBeLessThanOrEqual(b.x + b.w + 0.01)
      expect(y).toBeGreaterThanOrEqual(b.y - 0.01)
      expect(y).toBeLessThanOrEqual(b.y + b.h + 0.01)
    }
  })

  it('no two ids lie on one another, and none is cut off', () => {
    for (const print of [false, true]) {
      const { font, views } = assemblyViews(parts, print)
      for (const { tags, viewBox: [vx, vy, vw, vh] } of views) {
        const all = tags.map(letters(font))
        for (const a of all) {
          expect(a.x).toBeGreaterThanOrEqual(vx)
          expect(a.x + a.w).toBeLessThanOrEqual(vx + vw)
          expect(a.y).toBeGreaterThanOrEqual(vy)
          expect(a.y + a.h).toBeLessThanOrEqual(vy + vh)
          for (const b of all) if (a.id < b.id) {
            expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01, `${a.id} ${b.id}`).toBe(false)
          }
        }
      }
    }
  })

  it('the ids can be read: 10 px on a narrow phone, 3 mm on the page', () => {
    const phone = assemblyViews(parts)
    expect((phone.font * 280) / phone.views[0].viewBox[2]).toBeGreaterThanOrEqual(10)
    const paper = assemblyViews(parts, true)
    const [, , w, h] = paper.views[0].viewBox
    expect(paper.font * Math.min(128 / w, 166 / h)).toBeGreaterThanOrEqual(3)
  })

  it('the side turned to us is left out of the side view, and nothing else drawn later covers the shelves', () => {
    const [, side] = assemblyViews(parts).views
    const near = parts.find(p => p.role === 'side_left')!
    expect(side.boxes.some(b => b.id === near.id)).toBe(false)
    const far = side.boxes.findIndex(b => b.role === 'side_right')
    for (const [i, b] of side.boxes.entries()) if (b.role === 'shelf') expect(i).toBeGreaterThan(far)
  })
})

describe('spread', () => {
  it('leaves what has room where it is, and moves the rest apart by as little as it can', () => {
    expect(spread([0, 50, 100], 10)).toEqual([0, 50, 100])
    expect(spread([50, 50], 10)).toEqual([45, 55])
    expect(spread([0, 4, 100], 10)).toEqual([-3, 7, 100])
    const many = spread([1, 2, 3, 4, 20, 21], 10)
    for (let i = 1; i < many.length; i++) expect(many[i] - many[i - 1]).toBeGreaterThanOrEqual(10 - 1e-9)
  })
})
