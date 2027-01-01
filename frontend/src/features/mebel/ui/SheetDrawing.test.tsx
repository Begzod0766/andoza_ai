import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { computeProject, EMPTY_PRICE_BOOK, newProject, type NestResult } from '@/features/mebel/engine'
import { PrintView } from '@/features/mebel/export/PrintView'
import { NestingPanel } from './NestingPanel'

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
