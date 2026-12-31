import { describe, it, expect } from 'vitest'
import { materialKey, partFingerprint } from '../labels'
import { computeProject, EMPTY_PRICE_BOOK, newProject } from '@/features/mebel/engine'
import type { Part } from '@/features/mebel/engine'

const part: Part = {
  id: 'c1-side_left', cabinetId: 'c1', role: 'side_left', material: 'board', materialId: null, thickness: 18,
  finished: { length: 720, width: 560 }, cut: { length: 720, width: 558 }, grain: 'length',
  edges: { L1: { thickness: 2 } as Part['edges']['L1'], L2: null as unknown as Part['edges']['L2'], W1: null as unknown as Part['edges']['W1'], W2: null as unknown as Part['edges']['W2'] },
  qty: 1, placement: { x: 0, y: 0, z: 0, sx: 18, sy: 720, sz: 560 },
  holes: [{ kind: 'confirmat', face: 'A', u: 37, v: 50, diameter: 5, depth: 13 }],
}
const clone = (p: Part): Part => JSON.parse(JSON.stringify(p))

function mutate(what: string): [Part, string] {
  const p = clone(part)
  let name = 'LDSP Oq'
  if (what === 'length') p.finished.length += 1
  if (what === 'width') p.finished.width += 1
  if (what === 'thickness') p.thickness = 16
  if (what === 'material') name = 'LDSP Kulrang'
  if (what === 'grain') p.grain = 'width'
  if (what === 'edge') p.edges.L1 = { thickness: 0.4 } as Part['edges']['L1']
  if (what === 'hole') p.holes![0].u = 38
  return [p, name]
}

describe('partFingerprint', () => {
  it('is 6 base-36 characters and stable for equal input', () => {
    expect(partFingerprint(part, 'LDSP Oq')).toMatch(/^[0-9a-z]{6}$/)
    expect(partFingerprint(clone(part), 'LDSP Oq')).toBe(partFingerprint(part, 'LDSP Oq'))
  })

  it.each(['length', 'width', 'thickness', 'material', 'grain', 'edge', 'hole'])('changes with %s', (what) => {
    const [p, name] = mutate(what)
    expect(partFingerprint(p, name)).not.toBe(partFingerprint(part, 'LDSP Oq'))
  })

  it('changes with a groove, and only with one: a label printed before grooves still matches', () => {
    const plain = partFingerprint(part, 'LDSP Oq')
    expect(partFingerprint({ ...clone(part), grooves: [] }, 'LDSP Oq')).toBe(plain)
    const at = (depth: number) => partFingerprint({ ...clone(part), grooves: [{ face: 'A', fromBack: 16, width: 3, depth }] }, 'LDSP Oq')
    expect(new Set([plain, at(8), at(9)]).size).toBe(3)
  })

  it('changes with a slide\'s line on it', () => {
    const at = (slideLine?: number) => partFingerprint({ ...clone(part), slideLine }, 'LDSP Oq')
    expect(at()).toBe(partFingerprint(part, 'LDSP Oq'))
    expect(new Set([at(), at(32), at(30)]).size).toBe(3)
  })

  it('a part without holes still fingerprints', () => {
    expect(partFingerprint({ ...clone(part), holes: undefined }, 'LDSP Oq')).toMatch(/^[0-9a-z]{6}$/)
  })
})

describe('labels already on the parts', () => {
  const under = () => {
    const p = newProject('x')
    p.defaults.back.thickness = 4
    p.defaults.bottomJoint = 'under_sides'
    p.defaults.board.materialId = 'l16'
    p.cabinets = [{ ...p.cabinets[0], id: 'c1', label: 'M1' }, { ...p.cabinets[0], id: 'c2', label: 'M2', drawers: 2, position: { x: 600, z: 0 } }]
    return p
  }
  const code = (ps: Part[], id: string) => { const p = ps.find(x => x.id === id)!; return partFingerprint(p, materialKey(p)) }

  // Codes the calculator printed before the ends got their names: the same board, the same holes, for a job cut by them.
  it.each([['M1-01', 'wvstkh'], ['M1-02', 'zuzpyk'], ['M1-03', 'hjnr2s'], ['M1-08', '6va1ca'], ['M2-12', 'ay0u9i']])('%s keeps the code it was printed with', (id, printed) => {
    const p = under()
    p.defaults.drawerGrain = 'horizontal'
    expect(code(computeProject(p, EMPTY_PRICE_BOOK, {}, [], 1).parts, id)).toBe(printed)
  })

  it('the worker\'s phone, which may have no catalogue, gives every part the code the owner printed', () => {
    for (const name of ['ЛДСП 16x2070x2800', 'ЛДСП 18x2070x2800']) {
      const owner = computeProject(under(), EMPTY_PRICE_BOOK, { l16: { name, price: 1 } }).parts
      const phone = computeProject(under(), EMPTY_PRICE_BOOK, {}).parts
      expect(owner.map(p => code(owner, p.id))).toEqual(phone.map(p => code(phone, p.id)))
    }
  })

  it('a hole moved to the other end changes the code', () => {
    const side = computeProject(under(), EMPTY_PRICE_BOOK, {}).parts.find(p => p.id === 'M1-01')!
    const ends = (p: Part) => (p.holes ?? []).filter(h => h.face === 'W1' || h.face === 'W2')
    expect(ends(side).length).toBeGreaterThan(0)
    const moved = clone(side)
    for (const h of ends(moved)) h.face = h.face === 'W1' ? 'W2' : 'W1'
    expect(partFingerprint(moved, 'l16')).not.toBe(partFingerprint(side, 'l16'))
  })

  it('a box part\'s code still changes with the board chosen', () => {
    const other = under()
    other.defaults.board.materialId = 'dub'
    const box = (p: typeof other) => code(computeProject(p, EMPTY_PRICE_BOOK, {}).parts, 'M2-08')
    expect(box(other)).not.toBe(box(under()))
  })
})
