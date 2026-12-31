import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { PrintView } from '../PrintView'
import { computeProject, EMPTY_PRICE_BOOK, newProject } from '@/features/mebel/engine'
import i18n from '@/i18n'

function fourCabinets() {
  const p = newProject('Oshxona')
  p.cabinets = [0, 1, 2, 3].map(i => ({ ...p.cabinets[0], id: `c${i}`, label: `M${i + 1}`, position: { x: i * 600, z: 0 } }))
  return computeProject(p, EMPTY_PRICE_BOOK, {})
}

describe('PrintView sheets', () => {
  it('prints every sheet on its own page with its drawing, parts and cut order', () => {
    const result = fourCabinets()
    render(<PrintView name="Oshxona" result={result} snapshot={null} trim={10} materialName={() => null} />)
    const pages = screen.getAllByTestId('print-sheet')
    expect(pages).toHaveLength(result.nesting.reduce((n, x) => n + x.sheets.length, 0))
    const first = pages[0]
    expect(first.style.breakBefore).toBe('page')
    expect(first.querySelector('svg')).not.toBeNull()
    expect(first.querySelectorAll('[data-cut]').length).toBeGreaterThan(0)
    const sheet = result.nesting[0].sheets[0]
    const parts = within(first).getByRole('table', { name: i18n.t('mebel.nest.parts_on_sheet'), hidden: true })
    expect(within(parts).getAllByRole('row', { hidden: true })).toHaveLength(sheet.placements.length + 1)
    expect(first).toHaveTextContent(i18n.t('mebel.nest.cut_order'))
    const c = sheet.cuts[0]
    expect(first).toHaveTextContent(i18n.t('mebel.nest.cut_line', {
      n: c.order, dir: i18n.t(`mebel.nest.dir_${c.direction}`), len: Math.round(Math.abs(c.x2 - c.x1) + Math.abs(c.y2 - c.y1)), off: c.offset,
    }))
  })
})

describe('PrintView drilling', () => {
  it('prints a drilling page per drilled part and an assembly drawing per cabinet', () => {
    const result = fourCabinets()
    render(<PrintView name="Oshxona" result={result} snapshot={null} trim={10} materialName={() => null} cabinets={[0, 1, 2, 3].map(i => ({ id: `c${i}`, label: `M${i + 1}` }))} />)
    const drilled = result.parts.filter(p => (p.holes ?? []).length > 0)
    expect(screen.getAllByTestId('print-part')).toHaveLength(drilled.length)
    expect(screen.getAllByTestId('print-assembly')).toHaveLength(4)
  })
})

describe('PrintView drawer boxes', () => {
  it('box parts made alike share a page headed by all their ids; the lowest box, cut lower, has its own', () => {
    const p = newProject('Oshxona')
    p.cabinets[0] = { ...p.cabinets[0], id: 'c1', drawers: 3 }
    const result = computeProject(p, EMPTY_PRICE_BOOK, {})
    render(<PrintView name="Oshxona" result={result} snapshot={null} trim={10} materialName={() => null} />)
    const headings = screen.getAllByTestId('print-part').map(s => s.querySelector('h2')!.textContent!)
    const sides = result.parts.filter(x => x.role === 'drawer_side').map(x => x.id)
    expect(headings.filter(h => h.endsWith(i18n.t('mebel.part.drawer_side')))).toEqual([
      `${sides.slice(0, 4).join(', ')} — ${i18n.t('mebel.part.drawer_side')}`, `${sides.slice(4).join(', ')} — ${i18n.t('mebel.part.drawer_side')}`,
    ])
    // two sides, the bottom, two rails, two kinds of box side and two of box end
    expect(headings).toHaveLength(9)
  })
})

describe('PrintView parts that fit no sheet', () => {
  it('lists them, so a shop working from the PDF does not miss them', () => {
    const result = fourCabinets()
    result.nesting[0].unplaced = ['M1-01']
    render(<PrintView name="Oshxona" result={result} snapshot={null} trim={10} materialName={() => null} />)
    const box = screen.getByTestId('print-unplaced')
    expect(within(box).getByText(i18n.t('mebel.nest.unplaced_title'))).toBeInTheDocument()
    expect(within(box).getByText(`M1-01 — ${i18n.t('mebel.nest.unplaced_reason')}`)).toBeInTheDocument()
  })

  it('says nothing when every part is placed', () => {
    render(<PrintView name="Oshxona" result={fourCabinets()} snapshot={null} trim={10} materialName={() => null} />)
    expect(screen.queryByTestId('print-unplaced')).toBeNull()
  })
})
