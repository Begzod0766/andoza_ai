import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { computeProject, EMPTY_PRICE_BOOK, newProject, type NestResult, type NestedSheet } from '@/features/mebel/engine'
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

  it('on the screen its markup is the one it always had, to the letter', () => {
    const nested = {
      size: { length: 1000, width: 600 }, utilization: 0.1, offcuts: [],
      placements: [{ partId: 'M1-01', x: 10, y: 10, length: 100, width: 500, rotated: true }],
      cuts: [{ order: 1, direction: 'cross', x1: 110, y1: 10, x2: 110, y2: 590, offset: 100 }],
    } as unknown as NestedSheet
    const { container } = render(<SheetDrawing sheet={nested.size} material="board" nested={nested} trim={10} showCuts
      selectedPartId={null} onSelect={() => {}} label="x" />)
    expect(container.querySelector('svg')!.getAttribute('style') ?? '').toBe('')
    expect(container.querySelector('[data-part-id]')!.innerHTML).toBe(
      '<rect x="10" y="90" width="100" height="500" fill="#e8d5b5" stroke="#404040" stroke-width="3"></rect>'
      + '<text x="60" y="325.7" text-anchor="middle" dominant-baseline="middle" font-size="26" font-weight="700" fill="#111">M1-01 ⟳</text>'
      + '<text x="60" y="356.9" text-anchor="middle" dominant-baseline="middle" font-size="22.099999999999998" fill="#333">100×500</text>')
    expect(container.querySelector('[data-cut]')!.innerHTML).toBe(
      '<line x1="110" y1="590" x2="110" y2="10" stroke="#dc2626" stroke-width="4"></line>'
      + '<circle cx="110" cy="300" r="30" fill="#dc2626" stroke="none" stroke-width="4"></circle>'
      + '<text x="110" y="300" text-anchor="middle" dominant-baseline="central" font-size="32" font-weight="700" fill="#fff">1</text>')
  })
})

// 9 over the edge of a 2600×400 offcut was printed as 5, and 31 to 43 of a sheet of drawers had a later
// cut's line through them (second check of 2027-01-01, paper-708-1 and paper-708-2).
describe('the cuts\' numbers on paper', () => {
  const paper = (nest: NestResult, nested: NestedSheet, height: number) => render(<SheetDrawing sheet={nest.sheet} material={nest.material}
    nested={nested} trim={10} showCuts printHeight={height} selectedPartId={null} onSelect={() => {}} label="x" />).container.querySelector('svg')!
  const at = (e: Element, a: string) => Number(e.getAttribute(a))

  it('one that stands over an offcut\'s edge is not cropped by it', () => {
    const p = newProject('x')
    p.defaults.useOffcuts = true
    p.cabinets = [{ ...p.cabinets[0], id: 'c1', label: 'M1' }, { ...p.cabinets[0], id: 'c2', label: 'M2', type: 'wall', depth: 300, position: { x: 600, z: 0 } }]
    const nest = computeProject(p, EMPTY_PRICE_BOOK, {}, [{ id: 'o1', material: 'board', materialId: null, thickness: 18, length: 2600, width: 400 }]).nesting.find((n) => n.material === 'board')!
    const svg = paper(nest, nest.sheets.find((s) => s.stockId)!, 31)
    expect([...svg.querySelectorAll('[data-cut] circle')].some((c) => at(c, 'cy') < at(c, 'r'))).toBe(true)
    expect(svg.style.overflow).toBe('visible')
  })

  it('none has a cut\'s line through it or another number over it on a sheet of drawer parts', () => {
    const p = newProject('x')
    p.defaults.board = { materialId: 'gone', thickness: 18 }
    p.cabinets = [4, 3].map((drawers, i) => ({ ...p.cabinets[0], id: `c${i}`, label: `M${i + 1}`, width: [450, 700][i], height: 760, depth: 520, doors: 0, drawers, position: { x: i * 800, z: 0 } }))
    const nest = computeProject(p, EMPTY_PRICE_BOOK, {}).nesting.find((n) => n.thickness === 16)!
    const svg = paper(nest, nest.sheets[0], 120)
    const circles = [...svg.querySelectorAll('[data-cut] circle')], lines = [...svg.querySelectorAll('line')].filter((l) => !l.closest('pattern'))
    expect(circles.length).toBeGreaterThan(40)
    expect(lines).toHaveLength(circles.length)
    for (const l of lines) expect(l.compareDocumentPosition(circles[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    circles.forEach((a, i) => circles.slice(i + 1).forEach((b) =>
      expect(Math.hypot(at(a, 'cx') - at(b, 'cx'), at(a, 'cy') - at(b, 'cy'))).toBeGreaterThan(1.5 * at(a, 'r'))))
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

  it('and off the other cuts\' lines, and off a number that comes after it and has nowhere else to go', () => {
    const line = { x1: 0, y1: 10, x2: 200, y2: 10 }
    const [[x1]] = cutMarks([line, { x1: 100, y1: 0, x2: 100, y2: 80 }], [], 5)
    expect(Math.abs(x1 - 100)).toBeGreaterThan(5)
    const [[x2], next] = cutMarks([line, { x1: 100, y1: 16, x2: 100, y2: 18 }], [], 5)
    expect(next).toEqual([100, 17])
    expect(Math.abs(x2 - 100)).toBeGreaterThanOrEqual(10)
  })
})
