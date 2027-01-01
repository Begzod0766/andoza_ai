import { describe, it, expect } from 'vitest'
import { scannedPart } from '../scannedPart'
import { materialKey, partFingerprint, partKeys, partLabels, ROLE_CODE } from '../labels'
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

  // Two labels were both told they were one drawer side, and nobody was the next one (check of
  // 2027-01-01, labels-707-2).
  it('numbers moved by one among parts alike: each label has the part it was printed for', () => {
    const p = project()
    p.cabinets = [{ ...p.cabinets[0], drawers: 2 }]
    p.freeParts = []
    p.defaults.facade = { ...p.defaults.facade, kind: 'mdf' }
    const before = compute(p)
    const sides = before.filter(x => x.role === 'drawer_side' || x.role === 'drawer_end')
    p.defaults.facade = { ...p.defaults.facade, kind: 'ldsp' } // a front of its own before each drawer's parts
    const now = compute(p)
    const found = sides.map(x => scannedPart(now, label(before, y => y === x).scan))
    expect(found.map(f => f.part?.id)).toEqual(now.filter(x => x.role === 'drawer_side' || x.role === 'drawer_end').map(x => x.id))
    expect(found.every((f, i) => !f.changed && f.taken === (f.part!.id !== sides[i].id))).toBe(true)
    expect(found[1].taken).toBe(true)
  })

  it('a cabinet put in place of the label\'s, the same in everything: its part is as good', () => {
    const p = project()
    const { part, scan } = label(compute(p), x => x.role === 'side_left' && x.cabinetId === 'c2')
    p.cabinets[1].id = 'c9'
    expect(scannedPart(compute(p), scan)).toMatchObject({ part: { id: part.id, cabinetId: 'c9' }, changed: false, taken: false, gone: null })
  })

  it('one shelf fewer and the numbers moved on: the label of the one too many is not told it is another shelf', () => {
    const p = project()
    p.cabinets = [{ ...p.cabinets[1], shelves: 3 }]
    const before = compute(p)
    const labels = before.filter(x => x.role === 'shelf').map(x => label(before, y => y === x).scan)
    const back = before.filter(x => x.role !== 'shelf')
    const shelves = compute({ ...p, cabinets: [{ ...p.cabinets[0], shelves: 2 }] }).filter(x => x.role === 'shelf')
    // as if a part had come before the shelves
    const now = [...back, ...shelves.map((x, i) => ({ ...x, id: labels[i + 1].id! }))]
    expect(labels.map(l => scannedPart(now, l).part?.id ?? null)).toEqual([labels[1].id, labels[2].id, null])
  })

  it('whatever was edited: a part of the same kind, "changed" only if it did, and no two labels on one part while both their parts are there', () => {
    let seed = 7
    const int = (n: number) => Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n)
    let moved = 0
    for (let i = 0; i < 120; i++) {
      const p = project()
      for (const c of p.cabinets) Object.assign(c, { drawers: int(5), shelves: int(4) })
      const before = compute(p)
      const c = p.cabinets[int(2)]
      const facade = { ...p.defaults.facade, kind: (['mdf', 'ldsp', 'none'] as const)[int(3)] }
      const edits = [
        () => { c.drawers = int(5) }, () => { c.shelves = int(4) }, () => { c.height += 50 }, () => { p.defaults.facade = facade },
        () => { p.defaults.back = { ...p.defaults.back, kind: 'none' } }, () => { for (const x of p.cabinets) x.label = x.label === 'M1' ? 'M2' : 'M1' },
        () => { p.cabinets = [c] }, () => { c.id = 'c9' },
      ]
      for (let n = 1 + int(3); n > 0; n--) edits[int(edits.length)]()
      const now = compute(p)
      const [was, is] = [partKeys(before), partKeys(now)]
      const keysNow = new Map([...is].map(([x, key]) => [key, x]))
      const shown = new Map<Part, Part>()
      for (const x of before) {
        const { scan } = label(before, y => y === x)
        const f = scannedPart(now, scan)
        const own = keysNow.get(was.get(x)!)
        if (own) expect(f.part).toBe(own)
        if (f.part) {
          expect(ROLE_CODE[f.part.role]).toBe(ROLE_CODE[x.role])
          expect(f.changed).toBe(partFingerprint(f.part, materialKey(f.part)) !== scan.print)
        } else expect(f.gone).not.toBeNull()
        const numbered = now.find(y => y.id === scan.id)
        expect(f.taken).toBe(!!numbered && numbered !== f.part)
        moved += +f.taken
        if (own) {
          expect(shown.has(own)).toBe(false)
          shown.set(own, x)
        }
      }
    }
    expect(moved).toBeGreaterThan(100)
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
