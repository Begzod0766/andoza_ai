import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { computeProject, EMPTY_PRICE_BOOK, newProject, type NestResult } from '@/features/mebel/engine'
import { PrintView } from '@/features/mebel/export/PrintView'
import { NestingPanel } from './NestingPanel'
import { SheetDrawing } from './SheetDrawing'
import { cutMarks, fitWords } from './sheetWords'

/** Four cabinets, one 2000×1200 offcut in the store: the offcut first, then whole sheets. */
const cutFrom = (length = 2000, width = 1200) => {
  const p = newProject('x')
  p.defaults.useOffcuts = true
  p.cabinets = [0, 1, 2, 3].map((i) => ({ ...p.cabinets[0], id: `c${i}`, label: `M${i + 1}`, position: { x: i * 600, z: 0 } }))
  return computeProject(p, EMPTY_PRICE_BOOK, {}, [{ id: 'o1', material: 'board', materialId: null, thickness: 18, length, width }])
}
const boards = (n: NestResult[]) => n.find((x) => x.material === 'board')!.sheets
const drawn = (r: ReturnType<typeof cutFrom>, where: 'page' | 'print', trim = 10) => {
  render(where === 'page'
    ? <NestingPanel nesting={r.nesting} trim={trim} selectedPartId={null} onSelect={() => {}} materialName={() => null} />
    : <PrintView name="x" result={r} snapshot={null} trim={trim} materialName={() => null} />)
  const all = screen.getAllByTestId('sheet-outline').map((o) => o.closest('svg')!)
  const at = r.nesting.flatMap((n) => n.sheets).findIndex((s) => s.stockId)
  return { offcut: all[at], whole: all.find((_, i) => r.nesting.flatMap((n) => n.sheets)[i].stockId == null)! }
}
const size = (e: Element) => ['x', 'y', 'width', 'height'].map((a) => Number(e.getAttribute(a)))
const outline = (svg: Element) => size(svg.querySelector('[data-testid="sheet-outline"]')!)
const trimLine = (svg: Element) => svg.querySelector('[data-testid="sheet-trim"]')

// The offcut was drawn inside a whole sheet with its trim: the saw operator had a 2800 mm board on
// paper and a 2000 mm one in hand (review 2026-12-31, cutting-5).
describe.each(['page', 'print'] as const)('a sheet drawing on the %s', (where) => {
  it('an offcut has its own outline and no trim line, and every part and leftover lies inside it', () => {
    const r = cutFrom()
    const { offcut } = drawn(r, where)
    expect(offcut.getAttribute('viewBox')).toBe('0 0 2000 1200')
    expect(outline(offcut)).toEqual([0, 0, 2000, 1200])
    expect(trimLine(offcut)).toBeNull()
    const rects = [...offcut.querySelectorAll('rect')].filter((e) => e.closest('pattern') === null).map(size)
    expect(rects.length).toBeGreaterThan(1 + boards(r.nesting).find((s) => s.stockId)!.placements.length - 1)
    for (const [x, y, w, h] of rects) {
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(-0.01)
      expect(x + w).toBeLessThanOrEqual(2000.01)
      expect(y + h).toBeLessThanOrEqual(1200.01)
    }
  })

  it('a whole sheet is as it was: its own size and the trim', () => {
    const { whole } = drawn(cutFrom(), where)
    expect(whole.getAttribute('viewBox')).toBe('0 0 2800 2070')
    expect(outline(whole)).toEqual([0, 0, 2800, 2070])
    expect(size(trimLine(whole)!)).toEqual([10, 10, 2780, 2050])
    expect(whole.style.aspectRatio).toBe('')
  })

  it('a cut job\'s sheets keep the trim they were sawn with, whatever the settings say now', () => {
    const r = cutFrom()
    const { whole } = drawn({ ...r, nesting: r.nesting.map((n) => ({ ...n, trim: 10 })) }, where, 25)
    expect(size(trimLine(whole)!)).toEqual([10, 10, 2780, 2050])
  })

  it('an offcut longer than the sheet is whole on the drawing too', () => {
    const { offcut } = drawn(cutFrom(5580, 700), where)
    expect(offcut.getAttribute('viewBox')).toBe('0 0 5580 700')
  })
})

// The drawing is squeezed to leave room for its cuts, and its type went down with it, to 3.9 pt
// (check of 2027-01-01, print-707-1).
describe('a sheet drawing\'s type on paper', () => {
  const POINT = 72 / 25.4
  const project = () => {
    const p = newProject('x')
    p.cabinets = [4, 3, 0, 0].map((drawers, i) => ({ ...p.cabinets[0], id: `c${i}`, label: `M${i + 1}`, drawers, position: { x: i * 600, z: 0 } }))
    return computeProject(p, EMPTY_PRICE_BOOK, {})
  }
  const size = (e: Element) => Number(e.getAttribute('font-size'))

  it.each([150, 120, 95])('no id under 6.9 pt, no size under 5.9, no cut\'s number under 6.5, in a drawing %i mm high', (height) => {
    for (const nest of project().nesting) for (const nested of nest.sheets) {
      const { container, unmount } = render(<SheetDrawing sheet={nest.sheet} material={nest.material} nested={nested} trim={10} showCuts
        printHeight={height} selectedPartId={null} onSelect={() => {}} label="x" />)
      const svg = container.querySelector('svg')!
      expect(svg.style.maxHeight).toBe(`${height}mm`)
      const pt = (e: Element) => size(e) * (height / nested.size.width) * POINT
      const parts = [...svg.querySelectorAll('[data-part-id]')]
      expect(parts).toHaveLength(nested.placements.length)
      for (const part of parts) {
        const [id, ...rest] = part.querySelectorAll('text, tspan')
        expect(id.textContent).toContain(part.getAttribute('data-part-id'))
        expect(pt(id)).toBeGreaterThan(6.9)
        for (const s of rest) expect(pt(s)).toBeGreaterThan(5.9)
      }
      const cuts = [...svg.querySelectorAll('[data-cut] text')]
      expect(cuts).toHaveLength(nested.cuts.length)
      for (const c of cuts) expect(pt(c)).toBeGreaterThan(6.5)
      unmount()
    }
  })

  it('a long sheet, drawn small even with the page to itself, has the type of that drawing and no larger', () => {
    const [nest] = project().nesting
    const long = { ...nest.sheets[0], size: { length: 5600, width: 1220 } }
    const ids = (height: number) => {
      const { container, unmount } = render(<SheetDrawing sheet={long.size} material={nest.material} nested={long} trim={10} showCuts
        printHeight={height} selectedPartId={null} onSelect={() => {}} label="x" />)
      const least = Math.min(...[...container.querySelectorAll('[data-part-id] text[font-weight]')].map(size)) * (height / 1220)
      unmount()
      return least
    }
    const full = 264 * (1220 / 5600)
    expect(ids(32)).toBeCloseTo(34 * (full / 1220))
    expect(ids(full)).toBeCloseTo(34 * (full / 1220))
  })

  it('on the screen it stays as it was: both lines across the part, numbers in the middle of their cuts', () => {
    const [nest] = project().nesting
    const [nested] = nest.sheets
    const { container } = render(<SheetDrawing sheet={nest.sheet} material={nest.material} nested={nested} trim={10} showCuts
      selectedPartId={null} onSelect={() => {}} label="x" />)
    for (const part of container.querySelectorAll('[data-part-id]')) {
      expect(part.querySelectorAll('text')).toHaveLength(2)
      expect(part.querySelector('[transform]')).toBeNull()
    }
    nested.cuts.forEach((c, i) => {
      const circle = container.querySelectorAll('[data-cut] circle')[i]
      expect(Number(circle.getAttribute('cx'))).toBeCloseTo((c.x1 + c.x2) / 2)
      expect(Number(circle.getAttribute('r'))).toBe(30)
    })
  })
})

describe('words on a small part', () => {
  const fit = (length: number, width: number) => fitWords({ length, width }, 10, 'M1-01', '564×98')
  it('both lines, both in one line, or the id alone: whatever there is room for, up the part where it is narrow', () => {
    expect(fit(100, 30)).toMatchObject({ way: 'two', turned: false })
    expect(fit(30, 100)).toMatchObject({ way: 'two', turned: true })
    expect(fit(100, 15)).toMatchObject({ way: 'one', turned: false })
    expect(fit(15, 100)).toMatchObject({ way: 'one', turned: true })
    expect(fit(40, 15)).toMatchObject({ way: 'id', turned: false })
    expect(fit(20, 20)).toMatchObject({ way: 'id' })
  })

  it('a cut\'s number moves along its line off the words and off the numbers before it, and stays on the line', () => {
    const line = { x1: 0, y1: 10, x2: 200, y2: 10 }
    const words = { x: 100, y: 15, dx: 20, dy: 8 }
    const [[x1, y1], [x2, y2]] = cutMarks([line, line], [words], 5)
    expect([y1, y2]).toEqual([10, 10])
    for (const x of [x1, x2]) {
      expect(Math.abs(x - 100)).toBeGreaterThanOrEqual(25)
      expect(Math.abs(x - 100)).toBeLessThanOrEqual(95)
    }
    expect(Math.abs(x1 - x2)).toBeGreaterThanOrEqual(10)
    expect(cutMarks([line], [], 5)).toEqual([[100, 10]])
  })
})
