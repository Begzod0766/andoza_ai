import { describe, expect, it } from 'vitest'
import { computeProject, DEFAULTS, EMPTY_PRICE_BOOK, newProject, type FurnitureProject } from '@/features/mebel/engine'
import { fingerprint, openProject, sameProject } from '../openProject'

const stored = (change: (p: Record<string, never>) => void) => {
  const p = JSON.parse(JSON.stringify(newProject('Oshxona')))
  change(p)
  return p as FurnitureProject
}
const compute = (p: FurnitureProject) => computeProject(p, EMPTY_PRICE_BOOK, {}, [])

describe('openProject', () => {
  // Each of these is a project the server took before it checked the settings.
  it.each<[string, (p: Record<string, never>) => void]>([
    ['sheet: null', (p) => { (p.defaults as Record<string, unknown>).sheet = null }],
    ['no defaults at all', (p) => { (p as Record<string, unknown>).defaults = {} }],
    ['edge without its bands', (p) => { (p.defaults as Record<string, unknown>).edge = { premilled: true } }],
    ['board: null', (p) => { (p.defaults as Record<string, unknown>).board = null }],
    ['facade: null', (p) => { (p.defaults as Record<string, unknown>).facade = null }],
    ['kerf: null (a NaN that went through JSON)', (p) => { (p.defaults as Record<string, unknown>).kerf = null }],
    ['a cabinet with no position', (p) => { (p.cabinets as Record<string, unknown>[])[0].position = null }],
    ['a cabinet override that is null', (p) => { (p.cabinets as Record<string, unknown>[])[0].overrides = { board: null, sheet: null, facade: null, kerf: null } }],
    ['overrides: null', (p) => { (p.cabinets as Record<string, unknown>[])[0].overrides = null }],
    ['freeParts: null', (p) => { (p as Record<string, unknown>).freeParts = null }],
  ])('opens a project saved with %s', (_name, change) => {
    const result = compute(openProject('Oshxona', stored(change)))
    expect(result.errors).toEqual([])
    expect(result.parts.length).toBeGreaterThan(0)
  })

  it('leaves a good project as it was', () => {
    const p = newProject('Oshxona')
    p.defaults.sheet = { length: 3000, width: 2000 }
    p.defaults.useOffcuts = true
    p.cabinets[0].overrides = { board: { materialId: 'm1', thickness: 16 } }
    expect(openProject('Oshxona', p)).toEqual({ ...p, freeParts: [] })
  })

  it('takes the name kept beside the data', () => {
    expect(openProject('Yangi nom', newProject('Eski')).name).toBe('Yangi nom')
  })

  it('keeps a size that is wrong, for the person to correct', () => {
    const p = openProject('x', stored((s) => { (s.cabinets as Record<string, unknown>[])[0].width = 10 }))
    expect(p.cabinets[0].width).toBe(10)
  })

  it('keeps a setting the person has emptied empty: only what the server lacks gets a default', () => {
    const p = newProject('x')
    p.defaults.sheet.length = Number.NaN
    p.cabinets[0].position.x = Number.NaN
    const opened = openProject('x', p)
    expect([opened.defaults.sheet, opened.cabinets[0].position.x]).toEqual([{ length: Number.NaN, width: 2070 }, Number.NaN])
    expect(compute(opened).errors.map((e) => e.code)).toEqual(expect.arrayContaining(['sheet_size', 'position_range']))
  })

  it('does not hand out the shared defaults', () => {
    openProject('x', stored((s) => { (s.defaults as Record<string, unknown>).sheet = null })).defaults.sheet.length = 1
    expect(DEFAULTS.sheet.length).toBe(2800)
  })
})

describe('sameProject', () => {
  const p = newProject('Oshxona')
  const copy = (change: (x: FurnitureProject) => void = () => {}) => { const c = structuredClone(p); change(c); return { name: c.name, data: c } }

  it('sees through what storing changes: key order, added empty lists, dropped nulls', () => {
    const turned = Object.fromEntries(Object.entries(p).reverse()) as unknown as FurnitureProject
    expect(sameProject(copy(), { name: 'Oshxona', data: { ...turned, freeParts: [] } })).toBe(true)
    expect(sameProject(copy((x) => { (x.cabinets[0] as unknown as Record<string, unknown>).doors = null }), copy())).toBe(true)
  })
  it('sees a changed size, name or order of cabinets', () => {
    expect(sameProject(copy((x) => { x.cabinets[0].width = 601 }), copy())).toBe(false)
    expect(sameProject(copy((x) => { x.name = 'Boshqa' }), copy())).toBe(false)
    const two = copy((x) => { x.cabinets.push({ ...x.cabinets[0], id: 'b' }) })
    expect(sameProject(two, { ...two, data: { ...two.data, cabinets: [...two.data.cabinets].reverse() } })).toBe(false)
  })
  it('has the same fingerprint exactly when it is the same project', () => {
    const turned = Object.fromEntries(Object.entries(p).reverse()) as unknown as FurnitureProject
    const mine = fingerprint(copy())
    expect(mine).toMatch(/^[0-9a-f]{16}$/)
    expect(fingerprint({ name: ' Oshxona', data: { ...turned, freeParts: [] } })).toBe(mine)
    const others = Array.from({ length: 1000 }, (_, i) => fingerprint(copy((x) => { x.cabinets[0].width = 601 + i })))
    expect(new Set([mine, ...others]).size).toBe(1001)
    expect(fingerprint({ name: 'x', data: null as unknown as FurnitureProject })).toBe('')
  })
  it('compares names as they are saved: trimmed, a blank one as a dash', () => {
    expect(sameProject(copy((x) => { x.name = ' Oshxona ' }), copy())).toBe(true)
    expect(sameProject(copy((x) => { x.name = '  ' }), copy((x) => { x.name = '—' }))).toBe(true)
  })
})
