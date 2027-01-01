import { useState } from 'react'
import { afterEach, beforeEach, describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { newFreePart, newProject, validateProject, type FurnitureProject } from '@/features/mebel/engine'
import { ParamsPanel, type CatalogOptions } from './ParamsPanel'
import { ProjectErrors } from './ProjectErrors'
import i18n from '@/i18n'

const catalog: CatalogOptions = {
  ldsp: [{ id: 'l16', name: 'ЛДСП Белый 16x2070x2800' }, { id: 'l25', name: 'ЛДСП 25x2070x2800' }, { id: 'l', name: 'ЛДСП Белый' }],
  hdf: [{ id: 'h25', name: 'ХДФ 2800Х2070Х2.5мм' }, { id: 'h3', name: 'ХДФ белый 3 мм' }],
  kromka: [{ id: 'k08', name: 'Кромка ПВХ 0.80x22 мм' }, { id: 'k', name: 'Кромка ПВХ 22 мм белая' }, { id: 'kart', name: 'Кромка 15/1 Дуб' }],
  mdf: [{ id: 'm16', name: 'МДФ ЛАМ 16x2070x2800' }],
}

let now: FurnitureProject
function Panel({ start }: { start: FurnitureProject }) {
  const [project, setProject] = useState(start)
  now = project
  return <ConfirmProvider><ParamsPanel project={project} update={setProject} errors={validateProject(project).errors} catalog={catalog} /></ConfirmProvider>
}
const mount = (start = newProject('x')) => render(<Panel start={start} />)
const byId = (id: string) => document.getElementById(id) as HTMLSelectElement
const choose = (id: string, value: string) => fireEvent.change(byId(id), { target: { value } })
const optionsOf = (id: string) => [...byId(id).options].map((o) => o.value)

describe('ParamsPanel thicknesses', () => {
  it('offers every band and HDF thickness the shops sell', () => {
    mount()
    expect(optionsOf('mebel-edge-visible')).toEqual(['0', '0.4', '0.8', '1', '2'])
    expect(optionsOf('mebel-back-t')).toEqual(['2.5', '3', '4'])
    expect(byId('mebel-back-t').value).toBe('3')
    choose('mebel-back-t', '2.5')
    expect(now.defaults.back.thickness).toBe(2.5)
  })

  it('choosing a material sets the thickness its name gives', () => {
    mount()
    choose('mebel-board', 'l16')
    choose('mebel-back-mat', 'h25')
    choose('mebel-edge-visible-mat', 'k08')
    choose('mebel-edge-hidden-mat', 'k08')
    choose('mebel-facade-mat', 'l16')
    const d = now.defaults
    expect(d.board).toEqual({ materialId: 'l16', thickness: 16 })
    expect(d.back).toMatchObject({ materialId: 'h25', thickness: 2.5 })
    expect(d.edge.visible).toMatchObject({ materialId: 'k08', thickness: 0.8 })
    expect(d.edge.hidden).toMatchObject({ materialId: 'k08', thickness: 0.8 })
    expect(d.facade).toMatchObject({ materialId: 'l16', thickness: 16 })
    choose('mebel-facade-kind', 'mdf')
    choose('mebel-facade-t', '19')
    choose('mebel-facade-mat', 'm16')
    expect(now.defaults.facade).toMatchObject({ kind: 'mdf', materialId: 'm16', thickness: 16 })
  })

  it('leaves the thickness alone when the name has none, or one we do not cut; and it can be set by hand after', () => {
    mount()
    for (const id of ['l', 'l25', '']) {
      choose('mebel-board', id)
      expect(now.defaults.board).toEqual({ materialId: id || null, thickness: 18 })
    }
    choose('mebel-board', 'l16')
    choose('mebel-t', '18')
    expect(now.defaults.board).toEqual({ materialId: 'l16', thickness: 18 })
  })

  it('says when the chosen name gives no thickness, so it is set by hand', () => {
    mount()
    const hints = () => screen.queryAllByText(i18n.t('mebel.no_thickness_in_name')).length
    expect(hints()).toBe(0)
    choose('mebel-board', 'l')
    expect(hints()).toBe(1)
    // one the engine does not cut is named by the warning instead
    choose('mebel-board', 'l25')
    expect(hints()).toBe(0)
    choose('mebel-edge-visible-mat', 'k08')
    expect(hints()).toBe(0)
    choose('mebel-edge-visible-mat', 'k')
    expect(hints()).toBe(1)
  })

  it('an article number with a slash sets no band thickness: the same hint', () => {
    mount()
    choose('mebel-edge-visible-mat', 'kart')
    expect(now.defaults.edge.visible).toMatchObject({ materialId: 'kart', thickness: 2 })
    expect(screen.queryAllByText(i18n.t('mebel.no_thickness_in_name'))).toHaveLength(1)
  })

  it('says when the chosen name gives no sheet size: the layout is on the one set here', () => {
    const p = newProject('x')
    p.defaults.sheet = { length: 2750, width: 1830 }
    mount(p)
    const hint = () => screen.queryByText(i18n.t('mebel.no_size_in_name', { l: 2750, w: 1830 }))
    choose('mebel-board', 'l16')
    choose('mebel-edge-visible-mat', 'k')
    expect(hint()).toBeNull()
    choose('mebel-board', 'l')
    expect(hint()).toBeInTheDocument()
    // its thickness alone is not enough
    choose('mebel-board', 'l16')
    choose('mebel-back-mat', 'h3')
    expect(hint()).toBeInTheDocument()
    expect(now.defaults.back.thickness).toBe(3)
  })

  it('a chosen material the catalogue does not have is not shown as "not chosen", and can be cleared', () => {
    const p = newProject('x')
    p.defaults.back.materialId = 'gone'
    mount(p)
    const select = document.getElementById('mebel-back-mat') as HTMLSelectElement
    expect(select.value).toBe('gone')
    expect(select.selectedOptions[0]).toHaveTextContent(i18n.t('mebel.material_no_data'))
    choose('mebel-back-mat', '')
    expect(select.value).toBe('')
    expect(screen.queryByText(i18n.t('mebel.material_no_data'))).toBeNull()
  })

  it('opening a saved project changes nothing in it', () => {
    const saved = newProject('x')
    saved.defaults.back = { ...saved.defaults.back, thickness: 4, materialId: 'h25' }
    mount(saved)
    expect(now).toBe(saved)
    expect(byId('mebel-back-t').value).toBe('4')
  })

  it('marks the sheet side the server would refuse, and only that one', () => {
    mount()
    fireEvent.change(byId('mebel-sheet-l'), { target: { value: '28000' } })
    expect(byId('mebel-sheet-l')).toHaveAttribute('aria-invalid', 'true')
    expect(byId('mebel-sheet-w')).not.toHaveAttribute('aria-invalid')
    expect(screen.getByText(i18n.t('mebel.error.sheet_size', { min: 100, max: 10000 }))).toBeInTheDocument()
  })
})

describe('ParamsPanel errors', () => {
  const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o)
  const fieldError = (id: string) => {
    const field = byId(id)
    return field.getAttribute('aria-invalid') === 'true' ? document.getElementById(field.getAttribute('aria-describedby')!)!.textContent : null
  }
  const section = (name: string) => screen.getByTestId(`section-${name}`) as HTMLDetailsElement

  it.each([
    ['mebel-kerf', '11', 'kerf_range', 10, 'settings'], ['mebel-trim', '-1', 'trim_range', 50, 'settings'],
    ['mebel-trim', '', 'trim_range', 50, 'settings'], ['mebel-facade-gap', '6', 'gap_range', 5, 'facade'],
  ])('%s = "%s" is marked at its own field, with its range, in its opened section', (id, value, code, max, name) => {
    mount()
    expect(section(name).open).toBe(false)
    fireEvent.change(byId(id), { target: { value } })
    expect(fieldError(id)).toBe(t(`mebel.error.${code}`, { min: 0, max }))
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(1)
    expect(section(name).open).toBe(true)
    // put right, the section does not fold under the person's hands
    fireEvent.change(byId(id), { target: { value: '3' } })
    expect(fieldError(id)).toBeNull()
    expect(section(name).open).toBe(true)
  })

  it('a project that comes with a wrong setting opens with its section unfolded', () => {
    const p = newProject('x')
    p.defaults.kerf = 12
    mount(p)
    expect(section('settings').open).toBe(true)
    expect(section('facade').open).toBe(false)
  })

  it('a wrong door gap can be put right with the doors turned off', () => {
    const p = newProject('x')
    p.defaults.facade = { ...p.defaults.facade, kind: 'none', gap: 9 }
    mount(p)
    expect(fieldError('mebel-facade-gap')).toBe(t('mebel.error.gap_range', { min: 0, max: 5 }))
    fireEvent.change(byId('mebel-facade-gap'), { target: { value: '2' } })
    expect(byId('mebel-facade-gap')).toBeNull()
  })

  it('"whole millimetres" stands at the size it is about', () => {
    const p = newProject('x')
    p.cabinets[0].id = 'c1'
    mount(p)
    fireEvent.change(byId('c1-h'), { target: { value: '720.5' } })
    expect(fieldError('c1-h')).toBe(t('mebel.error.whole_mm'))
    expect(fieldError('c1-w')).toBeNull()
    expect(fieldError('c1-d')).toBeNull()
  })

  it('a count of doors there cannot be is marked at the doors', () => {
    const p = newProject('x')
    p.cabinets[0] = { ...p.cabinets[0], id: 'c1', doors: 3 as 2 }
    mount(p)
    expect(fieldError('c1-doors')).toBe(t('mebel.error.doors_range', { min: 0, max: 2 }))
  })
})

describe('ParamsPanel on a phone', () => {
  const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o)
  const shown: string[] = []
  beforeEach(() => {
    shown.length = 0
    Element.prototype.scrollIntoView = function () { shown.push(this.getAttribute('data-testid') ?? '') }
  })
  afterEach(() => { delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView })

  it('a new cabinet, a copy and a new free part are brought into view, once each', () => {
    mount()
    expect(shown).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: t('mebel.add.wall') }))
    expect(shown).toEqual(['cabinet-M2'])
    fireEvent.change(byId(`${now.cabinets[1].id}-w`), { target: { value: '500' } })
    expect(shown).toHaveLength(1)
    fireEvent.click(screen.getAllByRole('button', { name: t('mebel.duplicate') })[0])
    fireEvent.click(screen.getByRole('button', { name: t('mebel.free.add') }))
    expect(shown).toEqual(['cabinet-M2', 'cabinet-M3', 'free-D1'])
  })

  it('the cabinet over the limit is not: what is wrong is said at the top of the pane', () => {
    const p = newProject('x')
    p.cabinets = Array.from({ length: 30 }, (_, i) => ({ ...p.cabinets[0], id: `c${i}`, label: `M${i + 1}` }))
    const { rerender } = render(<ProjectErrors errors={validateProject(p).errors} />)
    expect(screen.queryByTestId('project-errors')).toBeNull()
    mount(p)
    fireEvent.click(screen.getByRole('button', { name: t('mebel.add.base') }))
    expect(now.cabinets).toHaveLength(31)
    expect(shown).toEqual([])
    rerender(<ProjectErrors errors={validateProject(now).errors} />)
    expect(screen.getByRole('alert')).toHaveTextContent(t('mebel.error.too_many_cabinets', { max: 30 }))
    expect(shown).toEqual(['project-errors'])
  })

  it('"Nusxa" and "Olib tashlash" are a finger high', () => {
    const p = newProject('x')
    p.freeParts = [newFreePart('D1')]
    mount(p)
    for (const name of ['mebel.duplicate', 'mebel.remove']) {
      const buttons = screen.getAllByRole('button', { name: t(name) })
      expect(buttons).toHaveLength(2)
      for (const b of buttons) expect(b.className).toContain('max-lg:min-h-10') // 40 px
    }
  })
})

describe('ProjectErrors', () => {
  it('says what concerns the whole project, and leaves out what has a field or a cabinet of its own', () => {
    const p = newProject('x')
    p.cabinets = []
    const { rerender } = render(<ProjectErrors errors={validateProject(p).errors} />)
    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('mebel.error.empty_project'))
    const q = newProject('x')
    q.defaults.kerf = 11
    q.defaults.facade.gap = 6
    q.defaults.sheet.length = 1
    q.cabinets[0].width = 1
    rerender(<ProjectErrors errors={validateProject(q).errors} />)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
