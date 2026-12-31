import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { computeProject, EMPTY_PRICE_BOOK, newCabinet, newProject, validateProject, type FurnitureProject, type RulesNumber } from '@/features/mebel/engine'
import { bomLabel, formatParams } from './format'
import { ParamsPanel } from './ParamsPanel'
import i18n, { type TKey } from '@/i18n'

let now: FurnitureProject
function Panel({ start, rules }: { start: FurnitureProject; rules?: RulesNumber }) {
  const [project, setProject] = useState(start)
  now = project
  return (
    <ConfirmProvider>
      <ParamsPanel project={project} update={setProject} errors={validateProject(project).errors} rules={rules}
        catalog={{ ldsp: [], hdf: [], kromka: [], mdf: [] }} />
    </ConfirmProvider>
  )
}
const project = (patch: (p: FurnitureProject) => void = () => {}) => { const p = newProject('x'); patch(p); return p }
const mount = (start = project(), rules?: RulesNumber) => render(<Panel start={start} rules={rules} />)
const byId = (id: string) => document.getElementById(id) as HTMLSelectElement | null
const choose = (id: string, value: string) => fireEvent.change(byId(id)!, { target: { value } })
const options = (id: string) => [...byId(id)!.options].map((o) => o.textContent)

describe('slides', () => {
  it('a type brings its own number, which may be changed after', () => {
    mount()
    expect(options('mebel-slide')).toEqual(['Sharikli, 45 mm', 'Sharikli, 35 mm', 'Rolikli, 11 mm (Hettich)', 'Rolikli, 15 mm (FGV, Blum)'])
    expect(options('mebel-slide-narrower')).toEqual(['24 mm', '25 mm', '26 mm', '27 mm'])
    expect([byId('mebel-slide')!.value, byId('mebel-slide-narrower')!.value]).toEqual(['ball45', '26'])
    for (const [type, narrower] of [['roller11', 25], ['ball35', 26], ['roller15', 25], ['ball45', 26]] as const) {
      choose('mebel-slide-narrower', '24')
      choose('mebel-slide', type)
      expect(now.defaults.slide).toEqual({ type, narrower })
    }
    choose('mebel-slide-narrower', '24')
    expect(now.defaults.slide).toEqual({ type: 'ball45', narrower: 24 })
    expect(screen.getByText(i18n.t('mebel.slide.hint'))).toBeInTheDocument()
  })

  it('a job cut by the old rules has neither them nor the groove, and says why', () => {
    mount(project((p) => { p.defaults.back.kind = 'hdf_groove' }), 1)
    expect(['mebel-slide', 'mebel-slide-narrower', 'mebel-groove'].filter(byId)).toEqual([])
    expect(screen.getByTestId('old-rules')).toHaveTextContent(i18n.t('mebel.old_rules'))
    expect(byId('mebel-drawer-grain')).not.toBeNull()
  })
})

describe('the groove', () => {
  it('has a width only when the back sits in one; by the HDF, or as chosen', () => {
    mount()
    expect(byId('mebel-groove')).toBeNull()
    choose('mebel-back', 'hdf_groove')
    expect(options('mebel-groove')).toEqual(["HDF bo'yicha (4 mm)", '3.2 mm', '4 mm', '4.5 mm', '5 mm'])
    choose('mebel-back-t', '4')
    expect(options('mebel-groove')[0]).toBe("HDF bo'yicha (5 mm)")
    choose('mebel-groove', '4.5')
    expect(now.defaults.back.grooveWidth).toBe(4.5)
    choose('mebel-groove', '0')
    expect(now.defaults.back.grooveWidth).toBe(0)
  })
})

describe('fronts', () => {
  it('the grain of drawer fronts: only of those cut here', () => {
    mount()
    expect(options('mebel-drawer-grain')).toEqual(['Vertikal (eshik bilan bir xil)', 'Gorizontal'])
    expect(byId('mebel-drawer-grain')!.value).toBe('vertical')
    choose('mebel-drawer-grain', 'horizontal')
    expect(now.defaults.drawerGrain).toBe('horizontal')
    for (const kind of ['mdf', 'none']) {
      choose('mebel-facade-kind', kind)
      expect(byId('mebel-drawer-grain')).toBeNull()
    }
  })

  it('the hinge side: only for a cabinet with one door', () => {
    mount(project((p) => {
      p.cabinets = [
        { ...newCabinet('M1', 0), id: 'one' },
        { ...newCabinet('M2', 600), id: 'wide', width: 800 },
        { ...newCabinet('M3', 1400), id: 'drawers', drawers: 3 },
        { ...newCabinet('M4', 2000), id: 'open', doors: 0 },
      ]
    }))
    expect(['one', 'wide', 'drawers', 'open'].filter((id) => byId(`${id}-hinge`))).toEqual(['one'])
    expect(byId('one-hinge')!.value).toBe('left')
    choose('one-hinge', 'right')
    expect(now.cabinets.map((c) => c.hinge)).toEqual(['right', undefined, undefined, undefined])
    choose('mebel-facade-kind', 'none')
    expect(byId('one-hinge')).toBeNull()
  })
})

describe('words', () => {
  it.each([
    ['uz', "Yo'naltiruvchi sharikli 45 mm, uzunligi 500 mm (juft)", "Yo'naltiruvchi 500 mm (juft)"],
    ['ru', 'Направляющие шариковые 45 мм, длина 500 мм (пара)', null],
    ['en', 'Slides, ball-bearing 45 mm, 500 mm long (pair)', null],
  ])('%s: the hardware list names the slides\' type; a job cut by the old rules has none', async (lng, line, old) => {
    await i18n.changeLanguage(lng)
    const p = project((x) => { x.cabinets[0].drawers = 3 })
    const label = (rules: RulesNumber) => bomLabel(computeProject(p, EMPTY_PRICE_BOOK, {}, [], rules).bom.find((b) => b.label.startsWith('slide_'))!, () => null)
    expect(label(2)).toBe(line)
    if (old) expect(label(1)).toBe(old)
    await i18n.changeLanguage('uz')
  })

  it.each(['uz', 'ru', 'en'])('%s: the warnings say the sizes and what to do', async (lng) => {
    await i18n.changeLanguage(lng)
    const p = project((x) => { x.cabinets[0] = { ...x.cabinets[0], width: 700, drawers: 3 }; x.defaults.back = { ...x.defaults.back, kind: 'hdf_groove', grooveWidth: 3.2 } })
    const said = computeProject(p, EMPTY_PRICE_BOOK, {}).warnings.map((w) => String(i18n.t(`mebel.warning.${w.code}` as TKey, formatParams(w.params))))
    // 700 − 36 − 26 = 638
    expect(said.filter((s) => s.includes('638') && s.includes('600') && /10–16/.test(s))).toHaveLength(1)
    expect(said.filter((s) => /3[.,]2/.test(s) && /3[.,]5/.test(s))).toHaveLength(1)
    expect(said.join()).not.toMatch(/\{\{|mebel\./)
    await i18n.changeLanguage('uz')
  })
})
