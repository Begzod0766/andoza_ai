import { describe, it, expect } from 'vitest'
import { scannedPart } from '../scannedPart'
import { partLabels } from '../labels'
import { computeProject, EMPTY_PRICE_BOOK, newFreePart, newProject, type FurnitureProject, type Part } from '@/features/mebel/engine'

const compute = (p: FurnitureProject) => computeProject(p, EMPTY_PRICE_BOOK, {}).parts
function project(): FurnitureProject {
  const p = newProject('x')
  p.cabinets = [{ ...p.cabinets[0], id: 'c1', label: 'M1', drawers: 3, doors: 0 }, { ...p.cabinets[0], id: 'c2', label: 'M2', shelves: 2, position: { x: 600, z: 0 } }]
  p.freeParts = [{ ...newFreePart('D1'), id: 'f1', name: 'Stoleshnitsa' }, { ...newFreePart('D2'), id: 'f2', name: 'Sokol' }]
  return p
}
/** What the label printed for a part carries. */
function label(parts: Part[], of: (p: Part) => boolean) {
  const part = parts.find(of)!
  const url = new URL(partLabels(parts, { token: 't', origin: 'https://x.uz', labelOf: () => '', materialName: () => '' }).find(l => l.partId === part.id)!.url)
  return { part, scan: { id: url.searchParams.get('p'), print: url.searchParams.get('v'), key: url.searchParams.get('k') } }
}

describe('scannedPart', () => {
  it('a label of a project nobody has touched opens its own part, every one of them', () => {
    const parts = compute(project())
    for (const p of parts) {
      const { scan } = label(parts, x => x === p)
      expect(scannedPart(parts, scan)).toEqual({ part: p, changed: false, taken: false, gone: null })
    }
  })

  it('its number went to another part: says so, and finds the part the label is for under its new number', () => {
    const p = project()
    const { part, scan } = label(compute(p), x => x.role === 'back' && x.cabinetId === 'c1')
    p.cabinets[0].shelves = 2 // a shelf in front of it in the list: every number after it moves on
    p.cabinets[0].drawers = 0
    const now = compute(p)
    const found = scannedPart(now, scan)
    expect(now.find(x => x.id === scan.id)?.role).not.toBe('back')
    expect(found).toMatchObject({ taken: true, gone: null })
    expect(found.part).toMatchObject({ role: 'back', cabinetId: 'c1' })
    expect(found.part!.id).not.toBe(part.id)
  })

  it('the label\'s part is no more: no part is shown for it, and the number is another\'s', () => {
    const p = project()
    const { scan } = label(compute(p), x => x.role === 'drawer_bottom')
    Object.assign(p.cabinets[0], { drawers: 0, shelves: 4, doors: 2 })
    const now = compute(p)
    expect(now.some(x => x.id === scan.id)).toBe(true)
    expect(scannedPart(now, scan)).toEqual({ part: null, changed: false, taken: true, gone: 'drawer_bottom' })
  })

  it('gone with its number: nothing is called another\'s', () => {
    const p = project()
    const { scan } = label(compute(p), x => x.role === 'shelf' && x.cabinetId === 'c2')
    p.cabinets = [p.cabinets[0]]
    expect(scannedPart(compute(p), scan)).toEqual({ part: null, changed: false, taken: false, gone: 'shelf' })
  })

  it('only its size changed: its own part, marked as changed', () => {
    const p = project()
    const { scan } = label(compute(p), x => x.role === 'side_left' && x.cabinetId === 'c2')
    p.cabinets[1].height = 800
    expect(scannedPart(compute(p), scan)).toMatchObject({ part: { id: scan.id, role: 'side_left' }, changed: true, taken: false })
  })

  it('a free part is known by itself: one taken out before it does not lend it its number', () => {
    const p = project()
    const parts = compute(p)
    const first = label(parts, x => x.name === 'Stoleshnitsa'), second = label(parts, x => x.name === 'Sokol')
    p.freeParts = [{ ...p.freeParts![1], label: 'D1' }]
    const now = compute(p)
    expect(scannedPart(now, second.scan)).toMatchObject({ part: { name: 'Sokol', id: first.part.id }, taken: false })
    // the same size under the same number, yet another part
    expect(scannedPart(now, first.scan)).toEqual({ part: null, changed: false, taken: true, gone: 'free' })
  })

  it('a label from before this, or one that cannot be read, goes by its number, as it did', () => {
    const p = project()
    const { part, scan } = label(compute(p), x => x.role === 'side_left')
    for (const key of [null, '', 'zz123451', 'sl', '<b>']) {
      expect(scannedPart(compute(p), { ...scan, key })).toEqual({ part, changed: false, taken: false, gone: null })
      expect(scannedPart(compute(p), { ...scan, key, print: 'zzzzzz' })).toMatchObject({ part, changed: true, taken: false })
      expect(scannedPart(compute(p), { ...scan, key, print: null })).toMatchObject({ part, changed: false })
      expect(scannedPart(compute(p), { ...scan, key, id: 'M9-01' })).toEqual({ part: null, changed: false, taken: false, gone: null })
    }
  })
})
