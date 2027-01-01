import { describe, it, expect } from 'vitest'
import { computeProject, layoutToKeep, newProject, producedOffcuts, RULES, usedStockIds } from '../index'
import type { CatalogPrices, FurnitureProject, NestResult, PriceBook, StockPiece } from '../index'

/** After "Kesildi" a job shows the layout it was sawn by, not one worked out again without the store
 *  (review 2026-12-31, cutting-1). */
const PRICES: PriceBook = {
  materials: {}, cutPerSheet: 40000, bandingPerMeter: { '0.4': 1500, '0.8': 2000, '1': 2500, '2': 3000 },
  hardware: { leg: 2000, confirmat: 300, shelfPin: 200, nail: 50, hinge: 9000, handle: 12000, hanger: 8000, slide: 45000 },
  markupPercent: 10, sheets: { board16: 480000, board18: 556000, back: 120000, mdfM2: 350000 }, bandPerMeter: { '0.4': 900, '0.8': 1400, '1': 1600, '2': 2500 },
}
const STORE: StockPiece[] = [{ id: 'o1', material: 'board', materialId: null, thickness: 18, length: 2000, width: 1200 }]

/** The audit's own example: four base cabinets 600×720×560 and one 2000×1200 offcut. */
function kitchen(): FurnitureProject {
  const p = newProject('Oshxona')
  p.defaults.useOffcuts = true
  p.cabinets = [0, 1, 2, 3].map(i => ({ ...p.cabinets[0], id: `c${i}`, label: `M${i + 1}`, position: { x: i * 600, z: 0 } }))
  return p
}
const before = (p: FurnitureProject, catalog: CatalogPrices = {}, store = STORE) => computeProject(p, PRICES, catalog, store)
/** As the server gives it back. */
const kept = (nesting: NestResult[], trim = 10): NestResult[] => JSON.parse(JSON.stringify(layoutToKeep(nesting, trim)))
/** The page of a cut job: the store is not laid out from. */
const after = (p: FurnitureProject, layout: NestResult[] | null, catalog: CatalogPrices = {}) => computeProject(p, PRICES, catalog, [], RULES, layout)
const sheets = (n: NestResult[]) => n.map(x => x.sheets)

describe('a cut job', () => {
  it('has the same sheets, parts and price as before "Kesildi"', () => {
    const was = before(kitchen())
    expect(usedStockIds(was.nesting)).toEqual(['o1'])
    const now = after(kitchen(), kept(was.nesting))
    expect(now.nesting).toEqual(was.nesting.map(n => ({ ...n, trim: 10 })))
    expect({ ...now, nesting: 0 }).toEqual({ ...was, nesting: 0 })
    // laid out again without the store it is another job: a sheet more, and dearer
    const again = after(kitchen(), null)
    expect(sheets(again.nesting)).not.toEqual(sheets(was.nesting))
    expect(again.total!).toBeGreaterThan(was.total!)
  })

  it('is laid out as it always was once a size changes, and shown as sawn again when it is put back', () => {
    const layout = kept(before(kitchen()).nesting)
    const edited = kitchen()
    edited.cabinets[2].width = 650
    expect(after(edited, layout)).toEqual(after(edited, null))
    edited.cabinets[2].width = 600
    expect(after(edited, layout).nesting).toEqual(layout)
  })

  it.each<[string, (p: FurnitureProject) => void]>([
    ['a cabinet more', p => { p.cabinets.push({ ...p.cabinets[0], id: 'c9', label: 'M9', position: { x: 2400, z: 0 } }) }],
    ['a cabinet less', p => { p.cabinets.pop() }],
    ['a cabinet renamed: other part ids', p => { p.cabinets[0].label = 'A' }],
    ['a thinner board', p => { p.defaults.board.thickness = 16 }],
    ['another board', p => { p.defaults.board.materialId = 'm1' }],
    ['another band, so other cut sizes', p => { p.defaults.edge.visible.thickness = 1 }],
  ])('%s: laid out anew', (_, edit) => {
    const layout = kept(before(kitchen()).nesting)
    const p = kitchen()
    edit(p)
    expect(after(p, layout)).toEqual(after(p, null))
  })

  it('what changes no part leaves it: the name, a price, the sheet and the saw in the settings', () => {
    const layout = kept(before(kitchen()).nesting)
    const p = kitchen()
    p.name = 'Oshxona 2'
    p.defaults.sheet = { length: 2440, width: 1220 }
    p.defaults.kerf = 5
    p.defaults.trim = 25
    const now = computeProject(p, { ...PRICES, cutPerSheet: 50000 }, {}, [], RULES, layout)
    expect(now.nesting).toEqual(layout)
    expect(now.nesting.every(n => n.trim === 10)).toBe(true)
    expect(now.bom.find(b => b.label === 'cut')!.unitPrice).toBe(50000)
  })

  it('a part turned on its sheet is still that part', () => {
    const p = kitchen()
    p.freeParts = [{ id: 'f1', label: 'D1', name: 'Taxta', length: 1000, width: 2600, qty: 1, material: 'board', grain: 'none', edges: { L1: 'visible', L2: null, W1: null, W2: null } }]
    const was = before(p)
    expect(was.nesting.some(n => n.sheets.some(s => s.placements.some(x => x.rotated)))).toBe(true)
    expect(after(p, kept(was.nesting)).nesting).toEqual(kept(was.nesting))
  })

  // Whether a drawer box is cut from the chosen board is read from its name in the catalogue.
  it('does not wait for the catalogue, nor change with it', () => {
    const p = kitchen()
    p.cabinets[0].drawers = 3
    p.defaults.board.materialId = 'm18'
    const catalog = { m18: { name: 'ЛДСП 18x2070x2800', price: 600000 } }
    const store = [{ ...STORE[0], materialId: 'm18' }]
    const was = before(p, catalog, store)
    const layout = kept(was.nesting)
    // not here yet; gone from the shop; its name says another thickness now
    for (const now of [{}, { m18: { name: 'ЛДСП 16x2070x2800', price: 600000 } }]) {
      const r = after(p, layout, now)
      expect(r.nesting).toEqual(layout)
      expect(r.parts).toEqual(was.parts)
      expect(r.nesting.some(n => n.sheetGuessed)).toBe(false)
    }
    // the other way round: boxes sawn from the chosen board
    p.defaults.board.thickness = 16
    const own = before(p, { m18: { name: 'LDSP oq', price: 1 } }, store)
    expect(after(p, kept(own.nesting), catalog).parts).toEqual(own.parts)
  })

  it('a layout that cannot be read is as good as none', () => {
    const p = kitchen()
    const layout = kept(before(p).nesting)
    const broken = [
      [{}], [null], layout.map(({ sheets: _, ...n }) => n), layout.map(n => ({ ...n, sheet: null })),
      layout.map(n => ({ ...n, sheets: n.sheets.map(({ cuts: _, ...s }) => s) })), layout.slice(1),
      layout.map(n => ({ ...n, unplaced: ['M1-01'] })),
    ] as unknown as NestResult[][]
    for (const b of broken) expect(after(p, b)).toEqual(after(p, null))
  })

  it('keeps nothing that was said of it while it could be laid out otherwise', () => {
    const p = kitchen()
    p.defaults.back.materialId = 'h1' // not in the catalogue: its sheet is a guess
    const was = before(p, {}, [{ ...STORE[0], thickness: 25 }])
    expect(was.nesting.some(n => n.sheetGuessed) && was.nesting.some(n => n.otherThickness)).toBe(true)
    expect(layoutToKeep(was.nesting, 10).some(n => 'sheetGuessed' in n || 'otherThickness' in n)).toBe(false)
    expect(producedOffcuts(layoutToKeep(was.nesting, 10))).toEqual(producedOffcuts(was.nesting))
  })
})
