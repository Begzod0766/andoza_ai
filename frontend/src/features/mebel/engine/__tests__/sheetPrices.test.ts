import { describe, it, expect } from 'vitest'
import { computeProject, EMPTY_PRICE_BOOK, layoutToKeep, type ListsToCome } from '../index'
import { newProject } from '../model'
import type { FurnitureProject, NestResult, PriceBook } from '../model'

const SHEETS = { board16: 480000, board18: 556000, back: 120000, mdfM2: 350000 }
const book = (sheets = SHEETS): PriceBook => ({ ...EMPTY_PRICE_BOOK, sheets })
const line = (p: FurnitureProject, prices: PriceBook, label: string, catalog = {}) =>
  computeProject(p, prices, catalog).bom.find(b => b.label === label)

describe('sheet prices in the price book', () => {
  it('prices LDSP by thickness and HDF when no material is chosen', () => {
    const p = newProject('x')
    expect(line(p, book(), 'board_18')).toMatchObject({ unitPrice: 556000 })
    expect(line(p, book(), 'back_3')).toMatchObject({ unitPrice: 120000 })
    // LDSP doors are cut from the same sheets
    expect(line(p, book(), 'facade_18')).toMatchObject({ unitPrice: 556000 })
    p.defaults.board.thickness = 16
    expect(line(p, book(), 'board_16')).toMatchObject({ unitPrice: 480000 })
  })

  it('MDF doors take the price per m²', () => {
    const p = newProject('x')
    p.defaults.facade = { ...p.defaults.facade, kind: 'mdf' }
    expect(line(p, book(), 'facade_mdf')).toMatchObject({ unit: 'm2', unitPrice: 350000 })
  })

  it('a chosen material keeps its own price first', () => {
    const p = newProject('x')
    p.defaults.board.materialId = 'm1'
    expect(line(p, book(), 'board_18', { m1: { name: 'ЛДСП 18x2070x2800', price: 600000 } })).toMatchObject({ unitPrice: 600000 })
    expect(line(p, { ...book(), materials: { m1: 590000 } }, 'board_18')).toMatchObject({ unitPrice: 590000 })
  })

  it('an old price book without sheet prices still leaves them unpriced', () => {
    expect(line(newProject('x'), EMPTY_PRICE_BOOK, 'board_18')).toMatchObject({ unitPrice: null })
  })
})

describe('the band\'s own price in the price book', () => {
  const BANDS = { '0.4': 900, '0.8': 1400, '1': 1600, '2': 2500 }
  const own = (p: FurnitureProject, catalog = {}, prices: PriceBook = { ...EMPTY_PRICE_BOOK, bandPerMeter: BANDS }) =>
    computeProject(p, prices, catalog).bom.filter(b => b.kind === 'edge').map(b => [b.label, b.unitPrice, b.total])

  // Every field of the price book filled, and the line still said "unpriced" (review 2026-12-31, cutting-6).
  it('prices a band by its thickness when none is chosen from the catalogue', () => {
    const p = newProject('x')
    const metres = computeProject(p, EMPTY_PRICE_BOOK, {}).edgeTotals
    const of = (t: number) => metres.find(e => e.thickness === t)!.metersWithWaste
    expect(own(p)).toEqual([['edge_2x22', 2500, 2500 * of(2)], ['edge_0.4x19', 900, 900 * of(0.4)]])
    p.defaults.edge.visible.thickness = 0.8
    p.defaults.edge.hidden.thickness = 1
    expect(own(p).map(x => x.slice(0, 2))).toEqual([['edge_0.8x22', 1400], ['edge_1x19', 1600]])
  })

  it('a chosen band keeps its own price, and takes this one when it has none', () => {
    const p = newProject('x')
    p.defaults.edge.visible.materialId = 'k2'
    expect(own(p, { k2: { name: 'Kromka 2x22', price: 3100 } })[0][1]).toBe(3100)
    expect(own(p, { k2: { name: 'Kromka 2x22', price: 3100 } }, { ...EMPTY_PRICE_BOOK, bandPerMeter: BANDS, materials: { k2: 2900 } })[0][1]).toBe(2900)
    expect(own(p)[0][1]).toBe(2500)
  })

  it('is not the rate for the work, which is a line of its own', () => {
    const { bom } = computeProject(newProject('x'), { ...EMPTY_PRICE_BOOK, bandPerMeter: BANDS, bandingPerMeter: { '0.4': 100, '0.8': 100, '1': 100, '2': 200 } }, {})
    expect(bom.filter(b => b.label.startsWith('banding_')).map(b => b.unitPrice)).toEqual([200, 100])
  })

  it('a price book saved before it leaves the line unpriced', () => {
    const { bandPerMeter: _, ...older } = EMPTY_PRICE_BOOK
    expect(own(newProject('x'), {}, older as PriceBook).map(x => x[1])).toEqual([null, null])
  })
})

describe('a chosen material whose catalogue list is not here', () => {
  const BOOK: PriceBook = {
    ...EMPTY_PRICE_BOOK, sheets: { board16: 480000, board18: 556000, back: 120000, mdfM2: 350000 }, bandPerMeter: { '0.4': 900, '0.8': 1400, '1': 1600, '2': 2500 },
  }
  const ALL: ListsToCome = new Set(['board', 'back', 'facade', 'edge'])
  const priced = (p: FurnitureProject, toCome?: ListsToCome, catalog = {}, prices = BOOK, sawn: NestResult[] | null = null) =>
    Object.fromEntries(computeProject(p, prices, catalog, [], undefined, sawn, toCome).bom
      .filter(b => ['board', 'back', 'facade', 'edge'].includes(b.kind)).map(b => [b.label, b.unitPrice]))
  const chosen = () => {
    const p = newProject('x')
    p.defaults.board.materialId = 'b'
    p.defaults.facade = { kind: 'ldsp', materialId: 'b', thickness: 18, gap: 2 }
    p.defaults.back.materialId = 'h'
    p.defaults.edge.visible.materialId = 'k'
    return p
  }

  // The workshop's price for any 2 mm band stood for a dearer chosen one (check of 2027-01-01, price-706-1).
  it('has no price until the list comes: the workshop\'s own is not its price', () => {
    const own = { board_18: 556000, facade_18: 556000, back_3: 120000, 'edge_2x22': 2500, 'edge_0.4x19': 900 }
    expect(priced(chosen(), ALL)).toEqual({ board_18: null, facade_18: null, back_3: null, 'edge_2x22': null, 'edge_0.4x19': 900 })
    expect(priced(chosen(), new Set(['edge']))).toEqual({ ...own, 'edge_2x22': null })
    // the lists came without them
    expect(priced(chosen(), new Set())).toEqual(own)
    // none chosen: there is nothing to wait for
    expect(priced(newProject('x'), ALL)).toEqual(own)
  })

  it('keeps the price typed for that very material', () => {
    expect(priced(chosen(), ALL, {}, { ...BOOK, materials: { b: 590000, h: 140000, k: 2900 } })).toMatchObject({ board_18: 590000, facade_18: 590000, back_3: 140000, 'edge_2x22': 2900 })
  })

  it('a door\'s m² of MDF waits for no list: the catalogue\'s price is for a sheet', () => {
    const p = newProject('x')
    p.defaults.facade = { kind: 'mdf', materialId: 'm', thickness: 18, gap: 2 }
    expect(priced(p, ALL).facade_mdf).toBe(350000)
  })

  it('nor is a drawer box\'s board priced while it may be the chosen one', () => {
    const p = chosen()
    p.cabinets[0].drawers = 3
    // set for 18 mm, and the chosen sheet is a 16 mm one: the boxes are cut from it
    const catalog = { b: { name: 'ЛДСП 16x2070x2800', price: 610000 } }
    expect(priced(p, ALL).board_16).toBeNull()
    expect(priced(p, new Set(), catalog).board_16).toBe(610000)
    // a job cut already says what its boxes were sawn from
    const { nesting } = computeProject(p, BOOK, { b: { name: 'ЛДСП 18x2070x2800', price: 610000 } })
    expect(priced(p, ALL, {}, BOOK, layoutToKeep(nesting, 10))).toMatchObject({ board_16: 480000, board_18: null })
  })
})

describe('with no price book', () => {
  // The catalogue's prices alone made a total (review 2026-12-31, cutting-17).
  it('nothing has a price, and it is not a thing to warn of', () => {
    const p = newProject('x')
    p.defaults.board.materialId = 'm1'
    const catalog = { m1: { name: 'ЛДСП 18x2070x2800', price: 600000 } }
    const r = computeProject(p, null, catalog)
    expect(r.total).toBeNull()
    expect(r.bom.length).toBeGreaterThan(5)
    expect(r.bom.every(b => b.unitPrice === null && b.total === null)).toBe(true)
    expect(r.warnings.map(w => w.code)).not.toContain('unpriced')
    // all the rest is as with it
    const priced = computeProject(p, EMPTY_PRICE_BOOK, catalog)
    expect({ ...r, bom: 0, total: 0, warnings: 0 }).toEqual({ ...priced, bom: 0, total: 0, warnings: 0 })
    expect(priced.total).toBeGreaterThan(0)
  })
})

describe('material thickness check', () => {
  const warn = (p: FurnitureProject, catalog: Record<string, { name: string; price: number }>) =>
    computeProject(p, EMPTY_PRICE_BOOK, catalog).warnings.filter(w => w.code.startsWith('thickness_'))

  it('warns when the chosen sheet is thinner than the setting', () => {
    const p = newProject('x')
    p.defaults.board.materialId = 'm1'
    expect(warn(p, { m1: { name: 'ЛДСП EXTRAVERT Белый 16x2070x2800', price: 1 } }))
      .toEqual([{ code: 'thickness_board', params: { expected: 18, actual: 16 } }])
  })

  it('reads the thickness from either end of the size and from HDF names', () => {
    const p = newProject('x')
    p.defaults.back = { ...p.defaults.back, thickness: 4, materialId: 'h1' }
    expect(warn(p, { h1: { name: 'ХДФ Шлифованный Kastamonu 2800Х2070Х3мм', price: 1 } }))
      .toEqual([{ code: 'thickness_back', params: { expected: 4, actual: 3 } }])
  })

  it('says nothing when it matches or the name gives no size', () => {
    const p = newProject('x')
    p.defaults.board.materialId = 'm1'
    expect(warn(p, { m1: { name: 'ЛДСП 18x2070x2800', price: 1 } })).toEqual([])
    expect(warn(p, { m1: { name: 'ЛДСП Белый', price: 1 } })).toEqual([])
  })
})
