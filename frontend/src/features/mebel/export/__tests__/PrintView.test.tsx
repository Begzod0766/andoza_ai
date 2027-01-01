import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render, screen, within } from '@testing-library/react'
import { PrintView, WHITE_PAPER } from '../PrintView'
import { sheetPage } from '../sheetPage'
import { computeProject, EMPTY_PRICE_BOOK, newProject } from '@/features/mebel/engine'
import { formatMm } from '@/features/mebel/ui/format'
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
      n: c.order, dir: i18n.t(`mebel.nest.dir_${c.direction}`), len: Math.round(Math.abs(c.x2 - c.x1) + Math.abs(c.y2 - c.y1)), off: formatMm(c.offset),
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

describe('PrintView sheet sizes', () => {
  it('print with the language\'s own decimal sign, like the cut list', async () => {
    await i18n.changeLanguage('ru')
    try {
      render(<PrintView name="Oshxona" result={fourCabinets()} snapshot={null} trim={10} materialName={() => null} />)
      const pages = screen.getAllByTestId('print-sheet').map(x => x.textContent).join(' ')
      expect(pages).toContain('719,6')
      expect(pages).not.toMatch(/\d\.\d/)
    } finally {
      await i18n.changeLanguage('uz')
    }
  })

  it('the price list prints them so too', async () => {
    await i18n.changeLanguage('ru')
    try {
      const p = newProject('Oshxona')
      p.defaults.facade.kind = 'mdf'
      const { container } = render(<PrintView name="Oshxona" result={computeProject(p, EMPTY_PRICE_BOOK, {})} snapshot={null} trim={10} materialName={() => null} />)
      expect(container.textContent).toContain('0,429')
      expect(container.textContent).not.toMatch(/\d\.\d/)
    } finally {
      await i18n.changeLanguage('uz')
    }
  })

  it('an offcut\'s page does not say it: its size is known', () => {
    const p = newProject('Oshxona')
    p.defaults.back.materialId = 'gone'
    p.defaults.useOffcuts = true
    const r = computeProject(p, EMPTY_PRICE_BOOK, {}, [{ id: 's', material: 'back', materialId: 'gone', thickness: 3, length: 1000, width: 800 }])
    render(<PrintView name="Oshxona" result={r} snapshot={null} trim={10} materialName={() => null} />)
    expect(screen.getAllByTestId('print-sheet').some(x => x.textContent!.includes(i18n.t('mebel.nest.sheet_guessed', { l: 2800, w: 2070 })))).toBe(false)
  })

  it('a board laid out without knowing its real sheet says so on its page', () => {
    const p = newProject('Oshxona')
    p.defaults.back.materialId = 'gone'
    render(<PrintView name="Oshxona" result={computeProject(p, EMPTY_PRICE_BOOK, {})} snapshot={null} trim={10} materialName={() => null} />)
    const marked = screen.getAllByTestId('print-sheet').filter(x => x.textContent!.includes(i18n.t('mebel.nest.sheet_guessed', { l: 2800, w: 2070 })))
    expect(marked).toHaveLength(1)
    expect(marked[0]).toHaveTextContent(i18n.t('mebel.material.back'))
  })
})

describe('PrintView sheet pages', () => {
  const shape = { cutChars: 38, aspect: 2750 / 1830, title: 60, note: 0 }

  it('the drawing, its parts and its cuts share one page where they fit', () => {
    for (const [parts, cuts] of [[1, 0], [1, 3], [8, 14], [20, 32], [31, 36], [45, 30]]) {
      const page = sheetPage({ ...shape, parts, cuts })
      expect(page.beside.reduce((a, b) => a + b, 0)).toBe(parts)
      expect(page.after).toEqual([])
      expect(page.drawing).toBeGreaterThanOrEqual(95)
      expect(page.cuts.pages, `${parts} ${cuts}`).toEqual([])
    }
  })

  it('cuts there is no room for go to the next page, and the drawing keeps its size and its parts', () => {
    const page = sheetPage({ ...shape, parts: 50, cuts: 90 })
    expect(page.cuts.pages).toEqual([90])
    expect(page.beside.reduce((a, b) => a + b, 0)).toBe(50)
    expect(page.drawing).toBeGreaterThanOrEqual(95)
  })

  it('parts there is no room for go to pages of their own, every one of them, in tables no longer than a page', () => {
    const page = sheetPage({ ...shape, parts: 200, cuts: 150, note: 130 })
    expect(page.beside).toEqual([])
    expect(page.after.flat().reduce((a, b) => a + b, 0)).toBe(200)
    for (const n of page.after.flat()) expect(n * 5.7 + 5.7).toBeLessThan(188)
  })

  it('cuts for more than a page are divided by it, each page under the sheet\'s title and the list\'s heading', () => {
    for (const cuts of [90, 180, 720]) {
      const { columns, pages } = sheetPage({ ...shape, parts: 90, cuts }).cuts
      expect(pages.reduce((a, b) => a + b, 0)).toBe(cuts)
      for (const n of pages) expect(Math.ceil(n / columns) * 3.71 + 5.5 + 7.5 + 3).toBeLessThan(188)
    }
    const result = fourCabinets()
    const [nest] = result.nesting
    const [sheet] = nest.sheets
    const many = { ...sheet, cuts: Array.from({ length: 400 }, (_, i) => ({ ...sheet.cuts[0], order: i + 1 })) }
    render(<PrintView name="Oshxona" result={{ ...result, nesting: [{ ...nest, sheets: [many] }] }} snapshot={null} trim={10} materialName={() => null} />)
    const title = screen.getByTestId('print-sheet').querySelector('h2')!.textContent
    const more = screen.getAllByTestId('print-sheet-more')
    expect(more.length).toBeGreaterThan(2)
    for (const page of more) {
      expect(page.querySelector('h2')!.textContent).toBe(title)
      expect(page).toHaveTextContent(i18n.t('mebel.nest.cut_order'))
    }
    expect(more.flatMap(page => [...page.querySelectorAll('li')]).map(li => parseInt(li.textContent!))).toEqual(many.cuts.map(c => c.order))
  })

  it('each table on those pages has the heading, and the page its sheet\'s title', () => {
    const result = fourCabinets()
    const [nest] = result.nesting
    const [sheet] = nest.sheets
    const many = { ...sheet, placements: Array.from({ length: 200 }, (_, i) => ({ ...sheet.placements[0], partId: `M1-${i}` })) }
    render(<PrintView name="Oshxona" result={{ ...result, nesting: [{ ...nest, sheets: [many] }] }} snapshot={null} trim={10} materialName={() => null} />)
    const title = screen.getByTestId('print-sheet').querySelector('h2')!.textContent
    const more = screen.getAllByTestId('print-sheet-more')
    const tables = more.flatMap(page => within(page).queryAllByRole('table', { hidden: true }))
    expect(tables.length).toBeGreaterThan(4)
    for (const x of tables) expect(within(x).getAllByRole('columnheader', { hidden: true })).toHaveLength(3)
    for (const page of more) {
      expect(page.style.breakBefore).toBe('page')
      expect(page.querySelector('h2')!.textContent).toBe(title)
    }
    expect(tables.flatMap(x => within(x).getAllByRole('row', { hidden: true }).slice(1))).toHaveLength(200)
  })
})

describe('PrintView assembly pages', () => {
  it('the drawing is made for the page: both views no taller than it leaves under the title', () => {
    const result = fourCabinets()
    render(<PrintView name="Oshxona" result={result} snapshot={null} trim={10} materialName={() => null} cabinets={[{ id: 'c0', label: 'M1' }]} />)
    const page = screen.getByTestId('print-assembly')
    expect(page.style.breakBefore).toBe('page')
    const views = [...page.querySelectorAll('svg')]
    expect(views).toHaveLength(2)
    for (const svg of views) expect(parseFloat(svg.style.maxHeight)).toBeLessThanOrEqual(170)
  })
})

describe('PrintView paper and picture', () => {
  it('is white whatever the theme, "Background graphics" on', () => {
    const { container } = render(<PrintView name="Oshxona" result={fourCabinets()} snapshot={null} trim={10} materialName={() => null} />)
    expect([...container.querySelectorAll('style')].map(s => s.textContent).join()).toContain(WHITE_PAPER)
  })

  it('has the day theme\'s words on it: a part without a price is not in the night\'s yellow', () => {
    render(<PrintView name="Oshxona" result={fourCabinets()} snapshot={null} trim={10} materialName={() => null} />)
    const css = readFileSync(join(__dirname, '../../../../styles/global.css'), 'utf8')
    const day = /data-app-theme='day'\] \{\s*--card:[^}]*/.exec(css)![0]
    const print = screen.getByTestId('mebel-print').style
    for (const token of ['--ink', '--card', '--accent', '--warn', '--ok']) {
      expect(print.getPropertyValue(token), token).toBe(new RegExp(`${token}: ([\\d ]+);`).exec(day)![1])
    }
  })

  it('has the picture it is given, drawn before the page goes to paper; none without WebGL', () => {
    const { rerender } = render(<PrintView name="Oshxona" result={fourCabinets()} snapshot="data:image/png;base64,AA" trim={10} materialName={() => null} />)
    const image = screen.getByTestId('mebel-print').querySelector('img')!
    expect(image.getAttribute('src')).toBe('data:image/png;base64,AA')
    expect(image.getAttribute('decoding')).toBe('sync')
    rerender(<PrintView name="Oshxona" result={fourCabinets()} snapshot={null} trim={10} materialName={() => null} />)
    expect(screen.getByTestId('mebel-print').querySelector('img')).toBeNull()
  })
})
