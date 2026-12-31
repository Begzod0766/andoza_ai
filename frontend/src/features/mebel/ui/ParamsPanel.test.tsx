import { useState } from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { newProject, validateProject, type FurnitureProject } from '@/features/mebel/engine'
import { ParamsPanel, type CatalogOptions } from './ParamsPanel'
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
