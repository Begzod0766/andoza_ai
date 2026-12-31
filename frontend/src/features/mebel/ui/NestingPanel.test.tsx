import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { BomPanel } from './BomPanel'
import { NestingPanel } from './NestingPanel'
import { WarningsList } from './WarningsList'
import { computeProject, EMPTY_PRICE_BOOK, newProject } from '@/features/mebel/engine'
import i18n from '@/i18n'

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o)
const sample = () => computeProject(newProject('x'), EMPTY_PRICE_BOOK, {}).nesting

describe('NestingPanel', () => {
  it('summarises each board: sheets and use', () => {
    const nesting = sample()
    render(<NestingPanel nesting={nesting} trim={10} selectedPartId={null} onSelect={() => {}} materialName={() => null} />)
    const board = nesting.find(n => n.material === 'board')!
    expect(screen.getByText(t('mebel.nest.summary', {
      name: t('mebel.material.board'), t: 18, bins: `${t('mebel.nest.whole', { count: board.sheets.length })} 2800×2070`, p: Math.round(board.utilization * 100),
    }))).toBeInTheDocument()
  })

  it('draws one sheet per sheet used', () => {
    const nesting = sample()
    render(<NestingPanel nesting={nesting} trim={10} selectedPartId={null} onSelect={() => {}} materialName={() => null} />)
    expect(screen.getAllByRole('img')).toHaveLength(nesting.reduce((n, x) => n + x.sheets.length, 0))
  })

  it('clicking a part on a drawing selects it', () => {
    const onSelect = vi.fn()
    const { container } = render(<NestingPanel nesting={sample()} trim={10} selectedPartId={null} onSelect={onSelect} materialName={() => null} />)
    fireEvent.click(container.querySelector('g[data-part-id="M1-03"]')!)
    expect(onSelect).toHaveBeenCalledWith('M1-03')
  })

  it('lists the parts that fit no sheet', () => {
    const p = newProject('x')
    p.defaults.sheet = { length: 500, width: 400 }
    const nesting = computeProject(p, EMPTY_PRICE_BOOK, {}).nesting
    render(<NestingPanel nesting={nesting} trim={10} selectedPartId={null} onSelect={() => {}} materialName={() => null} />)
    expect(screen.getByText(new RegExp(`M1-01.*${t('mebel.nest.unplaced_reason')}`))).toBeInTheDocument()
    expect(screen.queryAllByRole('img')).toHaveLength(0)
  })

  it('shows the cut numbers only when asked', () => {
    const { container } = render(<NestingPanel nesting={sample()} trim={10} selectedPartId={null} onSelect={() => {}} materialName={() => null} />)
    expect(container.querySelectorAll('[data-cut]').length).toBe(0)
    fireEvent.click(screen.getByRole('checkbox', { name: t('mebel.nest.show_cuts') }))
    expect(container.querySelectorAll('[data-cut]').length).toBeGreaterThan(0)
  })

  const hdfFrom = (stock: [number, number][], cabinets = 1) => {
    const p = newProject('x')
    p.defaults.useOffcuts = true
    p.cabinets = Array.from({ length: cabinets }, (_, i) => ({ ...p.cabinets[0], id: `c${i}`, label: `M${i + 1}`, position: { x: i * 600, z: 0 } }))
    return computeProject(p, EMPTY_PRICE_BOOK, {}, stock.map(([length, width], i) => ({ id: `s${i}`, material: 'back' as const, materialId: null, thickness: 3, length, width })))
  }
  const heading = (r: ReturnType<typeof hdfFrom>) => {
    const { unmount } = render(<NestingPanel nesting={r.nesting} trim={10} selectedPartId={null} onSelect={() => {}} materialName={() => null} />)
    const text = screen.getAllByRole('heading').map(h => h.textContent!).find(h => h.startsWith(t('mebel.material.back')))!
    unmount()
    return text
  }

  it('counts only the sheets to buy; a job cut from an offcut names no sheet', () => {
    const one = heading(hdfFrom([[1000, 800]]))
    expect(one).toContain(t('mebel.nest.from_store', { count: 1 }))
    expect(one).not.toContain('2800')
    // six backs: some from the offcut, the rest from one sheet
    const both = heading(hdfFrom([[1000, 800]], 6))
    expect(both).toContain(`${t('mebel.nest.whole', { count: 1 })} 2800×2070 + ${t('mebel.nest.from_store', { count: 1 })}`)
  })

  it('the price tab counts them the same way', () => {
    const r = hdfFrom([[1000, 800]], 6)
    render(<BomPanel bom={r.bom} total={r.total} hasUnpriced={r.hasUnpriced} nesting={r.nesting} materialName={() => null} />)
    const chip = screen.getAllByRole('listitem').find(x => x.textContent!.startsWith(t('mebel.material.back')))!
    expect(chip).toHaveTextContent(`${t('mebel.nest.whole', { count: 1 })} + ${t('mebel.nest.from_store', { count: 1 })}`)
  })

  it.each([['uz', 'HDF', '4 mm', '3 mm'], ['ru', 'ХДФ', '2,5 / 4 мм', '3 мм'], ['en', 'HDF', '2.5 / 4 mm', '3 mm']])('says in one line that offcuts of another thickness were left in the store (%s)', async (lng, name, has, needed) => {
    await i18n.changeLanguage(lng)
    try {
      const p = newProject('x')
      p.defaults.useOffcuts = true
      const pieces = (lng === 'uz' ? [4] : [4, 2.5]).map((thickness, i) => ({ id: `s${i}`, material: 'back' as const, materialId: null, thickness, length: 1500, width: 1000 }))
      const nesting = computeProject(p, EMPTY_PRICE_BOOK, {}, pieces).nesting
      render(<NestingPanel nesting={nesting} trim={10} selectedPartId={null} onSelect={() => {}} materialName={() => null} />)
      const lines = screen.getAllByTestId('other-thickness')
      expect(lines).toHaveLength(1)
      expect(lines[0].closest('section')!.querySelector('h3')!.textContent).toContain(name)
      expect(lines[0].textContent).toContain(String(pieces.length))
      expect(lines[0].textContent).toContain(has)
      expect(lines[0].textContent).toContain(needed)
    } finally {
      await i18n.changeLanguage('uz')
    }
  })

  it('says when a board is laid out without knowing its real sheet', () => {
    const p = newProject('x')
    p.defaults.back.materialId = 'h'
    const show = (catalog: Parameters<typeof computeProject>[2]) =>
      render(<NestingPanel nesting={computeProject(p, EMPTY_PRICE_BOOK, catalog).nesting} trim={10} selectedPartId={null} onSelect={() => {}} materialName={() => null} />)
    const { unmount } = show({})
    expect(screen.getAllByRole('alert').map(a => a.textContent)).toEqual([t('mebel.nest.sheet_guessed', { l: 2800, w: 2070 })])
    unmount()
    show({ h: { name: 'ХДФ 2500х2070х3мм', price: 1 } })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not say it of a job cut whole from an offcut, whose size is known', () => {
    const p = newProject('x')
    p.defaults.back.materialId = 'h'
    p.defaults.useOffcuts = true
    const r = computeProject(p, EMPTY_PRICE_BOOK, {}, [{ id: 's', material: 'back', materialId: 'h', thickness: 3, length: 1000, width: 800 }])
    render(<NestingPanel nesting={r.nesting} trim={10} selectedPartId={null} onSelect={() => {}} materialName={() => null} />)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('sizes on the drawing and in the warnings', () => {
  it('use the language\'s own decimal sign', async () => {
    await i18n.changeLanguage('ru')
    try {
      const { container } = render(<NestingPanel nesting={sample()} trim={10} selectedPartId={null} onSelect={() => {}} materialName={() => null} />)
      expect(container.querySelector('g[data-part-id="M1-01"]')!.textContent).toContain('719,6×')
      render(<WarningsList labelOf={() => null} warnings={[{ code: 'thickness_edge_visible', params: { expected: 2, actual: 0.8 } }]} />)
      expect(screen.getByText(/0,8 мм.*2 мм/)).toBeInTheDocument()
      // as thin as it is, not rounded
      render(<WarningsList labelOf={() => null} warnings={[{ code: 'thickness_edge_hidden', params: { expected: 0.4, actual: 0.45 } }]} />)
      expect(screen.getByText(/0,45 мм.*0,4 мм/)).toBeInTheDocument()
    } finally {
      await i18n.changeLanguage('uz')
    }
  })
})
