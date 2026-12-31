import { describe, it, expect } from 'vitest'
import { computeProject, EMPTY_PRICE_BOOK, sheetSize, thicknessOfBand, thicknessOfSheet, validateProject } from '../index'
import { bandThickness, sheetThickness } from '../materials'
import { DEFAULTS, newCabinet, newProject } from '../model'
import type { FurnitureProject, Part } from '../model'

type Catalog = Record<string, { name: string; price: number }>
const run = (p: FurnitureProject, catalog: Catalog = {}, prices = EMPTY_PRICE_BOOK) => computeProject(p, prices, catalog)
const part = (ps: Part[], role: Part['role']) => ps.find((p) => p.role === role)!
const warned = (p: FurnitureProject, catalog: Catalog) => run(p, catalog).warnings.filter((w) => w.code.startsWith('thickness_'))

describe('reading a catalogue name', () => {
  it.each([
    ['Кромка ПВХ 0.80x22 мм', 0.8], ['PVX 2x22', 2], ['Кромка 22х0,4', 0.4], ['ABS 1*19 mm', 1],
    // an article number in front is not the size
    ['Kromka 3025/2 19x0.8', 0.8], ['Кромка Белый', null], ['ЛДСП 16x2070x2800', null],
    // an article number with a slash is not a size when a size is there
    ['Кромка 15/1 0.8x22 · Mebel Market 24', 0.8],
    ['Egger W1000 ST9/2x22', 2],
    ['Кромка 0,4/19', 0.4],
    // the unit after each number, or no sign between them
    ['Кромка 22 мм х 0,8 мм', 0.8], ['Кромка 0.8 мм 22 мм', 0.8], ['Kromka 0.4mm/19mm', 0.4], ['Кромка ПВХ 2 мм белая', 2],
    // a thickness with its unit comes before an article number with a slash
    ['Кромка P100/2 0,8 мм 22 мм', 0.8], ['Кромка 15/1 0.8 мм 22 мм', 0.8], ['Кромка 2/22 мм', 2],
    ['КРОМКА 22ММ Х 0,8ММ', 0.8],
    // two thicknesses, or only a width: nobody can tell
    ['Кромка 0.4 мм и 2 мм', null], ['Кромка 22 мм', null], ['Кромка рулон 2 м', null],
  ])('band %s → %s', (name, t) => expect(bandThickness(name)).toBe(t))

  it.each([
    ['ХДФ лакированная 2500х2070х3мм', 3, { length: 2500, width: 2070 }],
    ['HDF 2.5x2070x2800', 2.5, { length: 2800, width: 2070 }],
    ['ЛДСП 16x1830x2750', 16, { length: 2750, width: 1830 }],
    ['ЛДСП Белый', null, null],
    ['ЛДСП Белый 16 мм 2750x1830', 16, { length: 2750, width: 1830 }],
    ['ЛДСП 2750мм x 1830мм x 16мм', 16, { length: 2750, width: 1830 }],
    ['LDSP 1830*2750, 18mm', 18, { length: 2750, width: 1830 }],
    ['ХДФ белый 3 мм', 3, null],
    ['ЛДСП 2750x1830 Белый', null, { length: 2750, width: 1830 }],
    ['ЛДСП 2750ММ Х 1830ММ Х 16ММ', 16, { length: 2750, width: 1830 }],
    ['LDSP 2750MM X 1830MM X 16MM', 16, { length: 2750, width: 1830 }],
    // a coating or a band is not the sheet: nothing we cut is that thin
    ['ЛДСП 16 мм, кромка 2 мм', 16, null],
    ['МДФ 18 мм с плёнкой 0.3 мм', 18, null],
    ['ЛДСП Дуб тиснение 0,3 мм', null, null],
    ['МДФ акрил 1 мм Белый глянец', null, null],
    ['ЛДСП 16 мм и 18 мм', null, null],
    ['ЛДСП полка 600x300', null, null],
  ])('sheet %s', (name, t, size) => {
    expect(sheetThickness(name)).toBe(t)
    expect(sheetSize(name)).toEqual(size)
  })

  it('gives a thickness to set only when the engine has it', () => {
    expect(thicknessOfBand('0.80x22')).toBe(0.8)
    expect(thicknessOfBand('0.6x22')).toBeNull()
    expect(thicknessOfSheet('board', 'ЛДСП 16x2070x2800')).toBe(16)
    expect(thicknessOfSheet('board', 'ЛДСП 25x2070x2800')).toBeNull()
    expect(thicknessOfSheet('back', 'ХДФ 2.5x2070x2800')).toBe(2.5)
    expect(thicknessOfSheet('facade', 'МДФ 19x2070x2800')).toBe(19)
    expect(thicknessOfSheet('facade', 'МДФ')).toBeNull()
  })
})

describe('0.8 mm edge band', () => {
  const shop: Catalog = { k08: { name: 'Кромка ПВХ 0.80x22 мм', price: 3000 } }

  it('is taken off the cut size: a 718×598 door is sawn 716.4×596.4, not 714×594', () => {
    const p = newProject('x')
    p.defaults.back.thickness = 4
    p.defaults.edge.visible = { materialId: 'k08', thickness: 0.8, width: 22 }
    const r = run(p, shop)
    expect(part(r.parts, 'door').cut).toEqual({ length: 716.4, width: 596.4 })
    // side: a 0.4 band at the top, a 0.8 one in front
    expect(part(r.parts, 'side_left').cut).toEqual({ length: 719.6, width: 555.2 })
    expect(warned(p, shop)).toEqual([])
  })

  it('warns when the setting differs from the chosen band', () => {
    const p = newProject('x')
    p.defaults.edge.visible.materialId = 'k08'
    p.defaults.edge.hidden.materialId = 'k08'
    expect(warned(p, shop)).toEqual([
      { code: 'thickness_edge_visible', params: { expected: 2, actual: 0.8 } },
      { code: 'thickness_edge_hidden', params: { expected: 0.4, actual: 0.8 } },
    ])
    // a band switched off is not used at all
    p.defaults.edge.hidden.thickness = 0
    expect(warned(p, shop).map((w) => w.code)).toEqual(['thickness_edge_visible'])
  })

  it('is banded at its own price from the price book', () => {
    const p = newProject('x')
    p.defaults.edge.visible = { materialId: 'k08', thickness: 0.8, width: 22 }
    expect(EMPTY_PRICE_BOOK.bandingPerMeter).toHaveProperty(['0.8'], null)
    const r = run(p, shop, { ...EMPTY_PRICE_BOOK, bandingPerMeter: { '0.4': 1000, '0.8': 1500, '1': 2000, '2': 3000 } })
    const band = r.bom.find((b) => b.label === 'banding_0.8')!
    expect(band).toMatchObject({ unitPrice: 1500, total: Math.round(band.qty * 1500) })
  })

  it('with no price for it in the price book: unpriced, never another thickness\'s price', () => {
    const p = newProject('x')
    p.defaults.edge.visible = { materialId: 'k08', thickness: 0.8, width: 22 }
    const r = run(p, shop, { ...EMPTY_PRICE_BOOK, bandingPerMeter: { '0.4': 1000, '1': 2000, '2': 3000 } })
    expect(r.bom.find((b) => b.label === 'banding_0.8')).toMatchObject({ unitPrice: null, total: null })
    expect(r.hasUnpriced).toBe(true)
  })
})

describe('HDF thickness', () => {
  it('3 mm in a new project; one saved without the setting keeps 4', () => {
    expect(newProject('x').defaults.back.thickness).toBe(3)
    expect(DEFAULTS.back.thickness).toBe(4)
  })

  it.each([[2.5, 557.5, 537.5], [3, 557, 537], [4, 556, 536]] as const)('%s mm: side %s, shelf %s deep', (t, side, shelf) => {
    const p = newProject('x')
    p.defaults.back.thickness = t
    const { parts } = run(p)
    expect(part(parts, 'side_left').finished).toEqual({ length: 720, width: side })
    expect(part(parts, 'shelf').finished).toEqual({ length: 562, width: shelf })
    expect(part(parts, 'back')).toMatchObject({ thickness: t, finished: { length: 598, width: 718 } })
  })

  it('is checked while drawer bottoms or free parts use it, even with no back', () => {
    const shop: Catalog = { h: { name: 'ХДФ 2800Х2070Х2.5мм', price: 1 } }
    const p = newProject('x')
    p.defaults.back = { ...p.defaults.back, kind: 'none', materialId: 'h' }
    expect(warned(p, shop)).toEqual([])
    p.cabinets[0].drawers = 2
    expect(warned(p, shop)).toEqual([{ code: 'thickness_back', params: { expected: 3, actual: 2.5 } }])
  })
})

describe('each board on its own sheet', () => {
  const shop: Catalog = { h: { name: 'ХДФ лакированная 2500х2070х3мм', price: 1 }, b: { name: 'ЛДСП 18x1830x2750', price: 1 } }

  it('takes the sheet from the catalogue name, so no part lies past its edge', () => {
    const p = newProject('x')
    p.cabinets = Array.from({ length: 6 }, (_, i) => newCabinet(`M${i + 1}`, i * 600))
    p.defaults.back.materialId = 'h'
    p.defaults.board.materialId = 'b'
    const r = run(p, shop)
    const of = (m: string) => r.nesting.find((n) => n.material === m)!
    expect(of('back').sheet).toEqual({ length: 2500, width: 2070 })
    expect(of('board').sheet).toEqual({ length: 2750, width: 1830 })
    for (const n of r.nesting) {
      for (const s of n.sheets) {
        for (const pl of s.placements) {
          expect(pl.x + pl.length).toBeLessThanOrEqual(n.sheet.length)
          expect(pl.y + pl.width).toBeLessThanOrEqual(n.sheet.width)
        }
      }
    }
  })

  it('no material, or no size in its name: the size in the settings', () => {
    const p = newProject('x')
    p.defaults.sheet = { length: 2750, width: 1830 }
    p.defaults.board.materialId = 'plain'
    const r = run(p, { plain: { name: 'ЛДСП Белый', price: 1 } })
    expect(r.nesting.every((n) => n.sheet.length === 2750 && n.sheet.width === 1830)).toBe(true)
  })

  it('the drawer boxes\' own sheets say it too: which board they are cut from is not known either', () => {
    const p = newProject('x')
    p.defaults.board = { materialId: 'b', thickness: 18 }
    p.cabinets[0].drawers = 3
    const guessed = (catalog: Catalog) => run(p, catalog).nesting.filter((n) => n.material === 'board').map((n) => [n.thickness, n.sheetGuessed ?? false])
    expect(guessed({})).toEqual([[18, true], [16, true]])
    expect(guessed({ b: { name: 'ЛДСП 18x2070x2800', price: 1 } })).toEqual([[18, false], [16, false]])
  })

  it('says which boards are laid out without knowing their sheet: a chosen material the catalogue does not hold', () => {
    const p = newProject('x')
    p.defaults.board.materialId = 'b'
    p.defaults.back.materialId = 'h'
    const guessed = (catalog: Catalog) => run(p, catalog).nesting.filter((n) => n.sheetGuessed).map((n) => n.material)
    expect(guessed({})).toEqual(['board', 'back'])
    expect(guessed({ b: shop.b })).toEqual(['back'])
    expect(guessed(shop)).toEqual([])
    // no size in its name: the size in the settings is meant for it. No material chosen: likewise
    expect(guessed({ b: { name: 'ЛДСП Белый', price: 1 }, h: shop.h })).toEqual([])
    expect(run(newProject('x')).nesting.some((n) => 'sheetGuessed' in n)).toBe(false)
  })

  it('the settings take what the server takes: whole mm from 100 to 10000', () => {
    const codes = (length: number) => {
      const p = newProject('x')
      p.defaults.sheet.length = length
      return validateProject(p).errors
    }
    expect(codes(10000)).toEqual([])
    for (const bad of [99, 10001, 28000, 2800.5]) {
      expect(codes(bad), String(bad)).toEqual([{ code: 'sheet_size', params: { min: 100, max: 10000 } }])
    }
  })
})

describe('a saved project with a setting missing inside a group', () => {
  it('gets that setting alone: 4 mm HDF, the rest as saved, every size a number', () => {
    const saved = newProject('x')
    saved.defaults.back.kind = 'hdf_groove'
    saved.defaults.edge.visible.thickness = 1
    const same = structuredClone(saved)
    same.defaults.back.thickness = 4
    delete (saved.defaults.back as Partial<typeof saved.defaults.back>).thickness
    delete (saved.defaults.edge as Partial<typeof saved.defaults.edge>).hidden
    const r = computeProject(saved, EMPTY_PRICE_BOOK, {})
    expect(r.errors).toEqual([])
    expect(r.parts).toEqual(computeProject(same, EMPTY_PRICE_BOOK, {}).parts)
    expect(r.parts.find((p) => p.role === 'back')!.thickness).toBe(4)
  })
})
