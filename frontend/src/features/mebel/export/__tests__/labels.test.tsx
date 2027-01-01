import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { partFingerprint, partKeys, partLabels, ROLE_CODE } from '../labels'
import { LabelsPrintView } from '../LabelsPrintView'
import { WHITE_PAPER } from '../PrintView'
import { computeProject, EMPTY_PRICE_BOOK, newProject } from '@/features/mebel/engine'
import i18n from '@/i18n'

function project(facade: 'ldsp' | 'mdf' = 'ldsp') {
  const p = newProject('Oshxona')
  p.defaults.facade = { ...p.defaults.facade, kind: facade }
  p.cabinets = [{ ...p.cabinets[0], id: 'c1', label: 'M1' }, { ...p.cabinets[0], id: 'c2', label: 'M2', drawers: 3, position: { x: 600, z: 0 } }]
  return computeProject(p, EMPTY_PRICE_BOOK, {})
}
const labelOf = (id: string) => (id === 'c1' ? 'M1' : 'M2')
const opts = { token: 'tok', origin: 'https://andozaai.uz', labelOf, materialName: () => 'LDSP' }

describe('partLabels', () => {
  it('one label per part the workshop cuts, in id order', () => {
    const r = project()
    const labels = partLabels(r.parts, opts)
    expect(labels).toHaveLength(r.parts.length)
    expect(labels.map(l => l.partId)).toEqual([...r.parts.map(p => p.id)].sort())
  })

  it('MDF doors are ordered, not cut: no label for them', () => {
    const labels = partLabels(project('mdf').parts, opts)
    expect(labels.some(l => l.role === 'door' || l.role === 'drawer_front')).toBe(false)
  })

  it('carries the finished size, the bands on each side and a link to the part', () => {
    const r = project()
    const side = r.parts.find(p => p.role === 'side_left' && p.cabinetId === 'c1')!
    const l = partLabels(r.parts, opts).find(x => x.partId === side.id)!
    expect(l).toMatchObject({ cabinet: 'M1', length: side.finished.length, width: side.finished.width, thickness: 18, grain: 'length' })
    expect(l.edges).toEqual({ L1: 2, L2: null, W1: 0.4, W2: null })
    expect(l.url).toBe(`https://andozaai.uz/d/tok?p=${encodeURIComponent(side.id)}&v=${partFingerprint(side, side.materialId ?? side.material)}&k=${partKeys(r.parts).get(side)}`)
  })

  it('the url encodes a part id that needs it', () => {
    const side = project().parts[0]
    const [l] = partLabels([{ ...side, id: 'free #1' }], opts)
    expect(l.url).toBe(`https://andozaai.uz/d/tok?p=free%20%231&v=${partFingerprint({ ...side, id: 'free #1' }, side.materialId ?? side.material)}&k=${partKeys([side]).get(side)}`)
    expect(new URL(l.url).searchParams.get('p')).toBe('free #1')
  })
})

describe('LabelsPrintView', () => {
  const labels = () => partLabels(project().parts, opts)

  it('A4: 70×37 mm labels on an A4 page, each with a QR code', () => {
    const { container } = render(<LabelsPrintView projectName="Oshxona" labels={labels()} format="a4" />)
    const all = screen.getAllByTestId('label')
    expect(all).toHaveLength(labels().length)
    expect(container.querySelector('style')!.textContent).toContain('size: A4 portrait')
    expect(all[0].getAttribute('style')).toContain('width: 70mm')
    expect(within(all[0]).getByTestId('qr').querySelectorAll('rect').length).toBeGreaterThan(20)
    expect(within(all[0]).getByText(labels()[0].partId)).toBeInTheDocument()
  })

  it('names the banded edges, so nobody has to know which end W1 is', () => {
    render(<LabelsPrintView projectName="Oshxona" labels={labels()} format="a4" />)
    const label = screen.getAllByTestId('label').find(x => x.textContent?.includes(i18n.t('mebel.part.side_left')))!
    expect(label).toHaveTextContent(`${i18n.t('mebel.edge_side.front')} 2 · ${i18n.t('mebel.edge_side.top')} 0.4`)
  })

  it('roll: a 58×40 mm page per label, and none after the last', () => {
    const { container } = render(<LabelsPrintView projectName="Oshxona" labels={labels()} format="roll" />)
    expect(container.querySelector('style')!.textContent).toContain('size: 58mm 40mm')
    const [first, ...others] = screen.getAllByTestId('label').map(l => l.getAttribute('style')!)
    // a break after each label left a blank sticker at the end of the roll
    for (const style of [first, ...others]) expect(style).not.toContain('break-after')
    expect(first).not.toContain('break-before')
    for (const style of others) expect(style).toContain('break-before: page')
  })
})

describe('partKeys', () => {
  it('no two parts of a project have the same, and the code is short enough for the QR as it was', () => {
    const p = newProject('x')
    p.cabinets = [{ ...p.cabinets[0], id: 'c1' }, { ...p.cabinets[0], id: 'c2', label: 'M2', drawers: 4, position: { x: 600, z: 0 } }]
    p.freeParts = ['f1', 'f2'].map((id, i) => ({ id, label: `D${i + 1}`, name: id, length: 500, width: 300, qty: 3, material: 'board' as const, grain: 'length' as const, edges: { L1: null, L2: null, W1: null, W2: null } }))
    const { parts } = computeProject(p, EMPTY_PRICE_BOOK, {})
    const keys = [...partKeys(parts).values()]
    expect(new Set(keys).size).toBe(parts.length)
    for (const k of keys) expect(k).toMatch(/^[a-z]{2}[0-9a-z]{5}\d{1,2}$/)
  })

  it('a role\'s two letters are printed on labels: they never change', () => {
    expect(ROLE_CODE).toEqual({
      side_left: 'sl', side_right: 'sr', bottom: 'bo', top: 'tp', rail_front: 'rf', rail_back: 'rb', shelf: 'sh', back: 'bk', door: 'dr',
      drawer_front: 'df', drawer_front_vertical: 'df', drawer_side: 'ds', drawer_end: 'de', drawer_bottom: 'db', free: 'fr',
    })
  })
})

describe('LabelsPrintView paper', () => {
  it('is white whatever the theme, "Background graphics" on', () => {
    for (const format of ['a4', 'roll'] as const) {
      const { container, unmount } = render(<LabelsPrintView projectName="x" labels={partLabels(project().parts, opts)} format={format} />)
      expect(container.querySelector('style')!.textContent).toContain(WHITE_PAPER)
      unmount()
    }
    expect(WHITE_PAPER).toMatch(/background(-color)?:\s*(#fff|white)[^;]*!important/)
  })
})

describe('free part labels', () => {
  it('carry the part\'s own name', () => {
    const p = newProject('Oshxona')
    p.freeParts = [{ id: 'f1', label: 'D1', name: 'Stoleshnitsa', length: 2400, width: 600, qty: 1, material: 'board', grain: 'length', edges: { L1: null, L2: null, W1: null, W2: null } }]
    const labels = partLabels(computeProject(p, EMPTY_PRICE_BOOK, {}).parts, { ...opts, labelOf: () => '' })
    const l = labels.find(x => x.partId === 'D1-1')!
    expect(l.name).toBe('Stoleshnitsa')
    render(<LabelsPrintView projectName="Oshxona" labels={[l]} format="a4" />)
    expect(screen.getByText('Stoleshnitsa')).toBeInTheDocument()
  })
})
