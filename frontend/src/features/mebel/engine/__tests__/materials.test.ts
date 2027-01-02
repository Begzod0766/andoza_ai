import { describe, it, expect } from 'vitest'
import { computeProject, EMPTY_PRICE_BOOK, sheetSize, thicknessOfBand, thicknessOfSheet, validateProject } from '../index'
import { bandThickness, sheetThickness } from '../materials'
import { DEFAULTS, newCabinet, newFreePart, newProject } from '../model'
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
    ['Кромка ПВХ 0,4/2 мм', null], ['Кромка 0.4-2 мм', null], ['Кромка 0,4 и 2 мм', null], ['Kromka 0.4 va 2 mm', null],
    ['Кромка 0,4/2x22 мм', null], ['Кромка 22х0,4/2', null], ['Кромка 0,4/2/22', null],
    // an article number with a slash is not a size: its other number is no band's width, or a letter stands before it
    ['Кромка 15/1 Дуб', null], ['Кромка P100/2 Белый', null], ['Кромка 3025/2', null], ['Кромка 100/2', null], ['Кромка W22/2 Дуб', null], ['Кромка 20/5 Дуб', null],
    ['Кромка 0.4/19/100', 0.4], ['Кромка 2/35', 2], ['Кромка 5/1 0.8x22', 0.8],
    // a length or a count after the size is no second thickness
    ['Кромка ПВХ 19х0,4 - 1 м', 0.4], ['Кромка ПВХ 22х2 мм - 1 м', 2], ['Кромка 22х2 - 1 п.м.', 2], ['Кромка 0,8 мм/1 рулон', 0.8], ['Kromka 2x22 - 1 dona', 2],
    // nor is an article number that stands apart from the size
    ['Кромка 5/2 2х22', 2], ['Кромка 2/1 2х22', 2], ['Кромка 1-2 22х2 мм', 2], ['Кромка 5/2х22', 2],
    // a fraction or a unit makes a pair with a slash a size, of any width
    ['Кромка 0,4/100 мм', 0.4], ['Кромка 0,8/12', 0.8], ['Кромка 2/100 мм', 2],
    ['Кромка 0,4/2 матовая', null], ['Кромка 22х0,4/1 мм', null], ['Кромка 0,4/2 мм - 1 м', null],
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
    // the sides in metres
    ['ЛДСП Белый 2,75х1,83х16', 16, { length: 2750, width: 1830 }],
    ['ХДФ 2.8x2.07x3mm', 3, { length: 2800, width: 2070 }],
    ['ХДФ 2,44x1,22x3', 3, { length: 2440, width: 1220 }],
    ['MDF 2.800x1.220x18 mm', 18, { length: 2800, width: 1220 }],
    ['ЛДСП 16х1,83х2,75', 16, { length: 2750, width: 1830 }],
    // which of the three is the thickness cannot be told, unless its unit says so
    ['ХДФ 2,5х2,8х2,07', null, null], ['ХДФ 2.8x2.07x2.5 мм', 2.5, null],
    ['ХДФ 16x2070x2,8', null, null],
    // no side is that short, no sheet that thin
    ['ЛДСП 0,8х2,8х16', null, null], ['МДФ 2,8х2,07х2', null, null],
    // a piece, not a whole sheet: its thickness is as plain
    ['МДФ 16x200x600', 16, null], ['МДФ наличник 16х80х2150', 16, null], ['МДФ рейка 16х40х2750', 16, null], ['ЛДСП 16x2070x28', 16, null],
    // two thicknesses: nobody can tell; an article number is not one
    ['ЛДСП 16/18 мм белый', null, null], ['ЛДСП 16-18 мм', null, null], ['ЛДСП 16 и 18 мм', null, null],
    ['ЛДСП 16/18x2070x2800', null, { length: 2800, width: 2070 }], ['ЛДСП 2800x2070x16/18 мм', null, { length: 2800, width: 2070 }],
    ['ЛДСП H1145 ST10-16 мм', 16, null], ['ЛДСП 3025/16 мм', 16, null], ['ЛДСП 2/16 мм', 16, null],
    ['ЛДСП 16/18 матовый', null, null], ['ЛДСП 16/18 листовой', null, null], ['ЛДСП 2750х1830х16/18 - 10 шт', null, { length: 2750, width: 1830 }], ['ХДФ 3,2-3 мм', null, null],
    // an area, a count or a grade after the thickness is no second one
    ['ЛДСП Белый 2750х1830х16 мм - 5,03 м2', 16, { length: 2750, width: 1830 }], ['ЛДСП 2750х1830х16 - 10 шт', 16, { length: 2750, width: 1830 }],
    ['ХДФ 2800х2070х3мм/20 листов', 3, { length: 2800, width: 2070 }], ['ЛДСП 2800х2070х16/5,796м2', 16, { length: 2800, width: 2070 }],
    ['ЛДСП 2800х2070х16 - 5,796', 16, { length: 2800, width: 2070 }], ['ЛДСП 2,75х1,83х16 - 5,03 м²', 16, { length: 2750, width: 1830 }],
    ['LDSP 2750x1830x16 - 10 dona', 16, { length: 2750, width: 1830 }], ['LDSP 18 mm / 5 m2', 18, null], ['ЛДСП 16 мм - 2,75х1,83', 16, null], ['ЛДСП 16 мм - 2,5х1,83', 16, null], ['ЛДСП 16 мм - 4 цвета', 16, null],
    // nor is a pair that stands apart from the size
    ['ЛДСП 16/25 Дуб 2750х1830х16', 16, { length: 2750, width: 1830 }],
  ])('sheet %s', (name, t, size) => {
    expect(sheetThickness(name)).toBe(t)
    expect(sheetSize(name)).toEqual(size)
  })

  // Finding 6 of 2027-01-02: these gave no size, and the parts were laid out on the sheet of the settings
  const sheet2440 = { length: 2440, width: 1220 }
  it.each([
    ['LDSP 18 mm 2,44 × 1,22 m', 18, sheet2440], ['ЛДСП 18 мм 2,44 × 1,22 м', 18, sheet2440], ['ЛДСП 18 ММ 2.44Х1.22 М', 18, sheet2440],
    ['ЛДСП 2,44м х 1,22м, 18 мм', 18, sheet2440], ['ЛДСП 2,44мх1,22мх18мм', 18, sheet2440], ['LDSP 2,44 x 1,22 m x 18 mm', 18, sheet2440],
    ['ХДФ 2,5 мм х 2,8 м х 2,07 м', 2.5, { length: 2800, width: 2070 }], ['ЛДСП 18,0 х 2,44 м х 1,22 м', 18, sheet2440], ['ЛДСП 16 мм 3 м х 1,83 м.', 16, { length: 3000, width: 1830 }],
    ['LDSP 18 mm 2 440 × 1 220 mm', 18, sheet2440], ['ЛДСП 18 мм 2 440 × 1 220 мм', 18, sheet2440], ['ЛДСП 18 мм 2\u00a0440х1\u00a0220', 18, sheet2440],
    ['ЛДСП 2 440 мм х 1 220 мм х 18 мм', 18, sheet2440], ['ЛДСП 18х2 440х1 220', 18, sheet2440], ['МДФ 16 x 2 800 x 2 070 mm', 16, { length: 2800, width: 2070 }],
    // the end of a side is no thickness
    ['ЛДСП 18 мм 2 440 × 1 020 мм', 18, { length: 2440, width: 1020 }],
    ['ЛДСП 16/18 мм 2,44 × 1,22 м', null, sheet2440],
    // a size in millimetres is read first, as ever
    ['ЛДСП 16 мм 2,44 × 1,22 м, лист 2800x2070', 16, { length: 2800, width: 2070 }],
  ])('sheet %s: metres with their unit, or a space between the thousands', (name, t, size) => {
    expect(sheetThickness(name)).toBe(t)
    expect(sheetSize(name)).toEqual(size)
    expect(sheetSize(`${name} · Mebel Market 24`)).toEqual(size)
  })

  it.each([
    // an article number with a space in it
    ['ЛДСП H 1 145 ST10 16 мм', 16], ['ЛДСП U 2 440 16 мм', 16], ['ЛДСП арт. 12 800 × 2 070 16 мм', 16], ['ЛДСП 02 440 × 1 220 16 мм', 16], ['ЛДСП W1 220 × 2 440 16 мм', 16],
    ['ЛДСП 2 440 × 300 16 мм', 16], ['ЛДСП 8 622 × 1 220 16 мм', 16], ['ЛДСП 3 025 1 220 16 мм', 16],
    // an area, a length, no side of a sheet
    ['ЛДСП 16 мм 2,75 х 1,83 = 5,03 м2', 16], ['ЛДСП 16 мм 2,75х1,83 м2', 16], ['ЛДСП 16 мм 2,75х1,83 м²', 16], ['ЛДСП 16 мм 0,3 х 50 м', 16], ['ЛДСП 16 мм 2,8 м', 16],
    // which of the three is the thickness cannot be told
    ['ХДФ 2,5х2,8х2,07 м', null],
  ])('sheet %s: no size', (name, t) => {
    expect(sheetThickness(name)).toBe(t)
    expect(sheetSize(name)).toBeNull()
  })

  // M-5 of the check of PR #721: 0.018 and 10 were read as the thickness
  const sheet2800 = { length: 2800, width: 2070 }
  it.each([
    // the thickness in metres like the sides
    ['LDSP 2,44 x 1,22 x 0,018 м', 18, sheet2440], ['LDSP 2.44m x 1.22m x 0.018m', 18, sheet2440], ['ЛДСП 0,016 х 2,8 х 2,07 м', 16, sheet2800],
    ['ХДФ 2,8 м х 2,07 м х 0,0025 м', 2.5, sheet2800], ['ХДФ 2800х2070х0,0032 м', 3.2, sheet2800], ['ЛДСП 2,44 x 1,22 x 0,018', 18, sheet2440],
    // how many there are
    ['ЛДСП 18 мм 2 440 х 1 220 х 10 шт', 18, sheet2440], ['ЛДСП 18 мм 2,44 м х 1,22 м х 10 шт.', 18, sheet2440], ['ЛДСП 18 мм 2440х1220х10шт', 18, sheet2440],
    ['ЛДСП 16 мм 2,8х2,07х10 шт', 16, sheet2800], ['LDSP 18 mm 2 440 x 1 220 x 10 dona', 18, sheet2440], ['LDSP 18 mm 2440x1220x10 ta', 18, sheet2440],
    ['ЛДСП 18 мм 2440х1220 х 3 листа', 18, sheet2440], ['ЛДСП 18 мм 2440х1220 х 20 листов', 18, sheet2440], ['LDSP 18 mm 2440x1220 x 10 list', 18, sheet2440],
    ['ЛДСП 16 мм 2,75 м x 1,83 м x 3 сорт', 16, { length: 2750, width: 1830 }], ['ЛДСП 16/18 мм 2440х1220х10 шт', null, sheet2440],
    // no board is 2 mm or thinner, unless it says so
    ['ЛДСП 16 мм 1 830 x 2 750 x 1', 16, { length: 2750, width: 1830 }], ['ЛДСП 2750x1830x2', null, { length: 2750, width: 1830 }],
    ['ХДФ 2800x2070x2 мм', 2, sheet2800], ['HPL 2800x2070x0,8', 0.8, sheet2800],
    // the thickness as it was: a sheet of 16, a count after it, a thickness that is not the last of the three
    ['ЛДСП 2800x2070x16 лист', 16, sheet2800], ['LDSP 2800x2070x16 list', 16, sheet2800], ['ЛДСП 2800x2070x16 листовой', 16, sheet2800],
    ['ЛДСП 2800x2070x16 x 10 шт', 16, sheet2800], ['ЛДСП 2800x2070x16 мм 10 шт', 16, sheet2800], ['ЛДСП 16x2070x2800 листов', 16, sheet2800], ['ЛДСП 16x2070x2800 шт', 16, sheet2800], ['ЛДСП 16x2070x2800 лист, рейка 4 мм', 16, sheet2800],
  ])('sheet %s: a third number that is no thickness in millimetres', (name, t, size) => {
    expect(sheetThickness(name)).toBe(t)
    expect(sheetSize(name)).toEqual(size)
    expect(sheetThickness(`${name} · Mebel Market 24`)).toBe(t)
  })

  // N-1 of the recheck of PR #721: a word after the thickness took it for a count
  const sheet2750 = { length: 2750, width: 1830 }
  it.each([
    // what the sheet is
    ['ЛДСП 2750х1830х18 сорт 1', 18, sheet2750], ['Фанера ФК 1525х1525х18 сорт 4/4', 18, { length: 1525, width: 1525 }], ['ЛДСП 2750х1830х18 сорт А', 18, sheet2750],
    ['ЛДСП 2750х1830х18 цвет белый', 18, sheet2750], ['ЛДСП 2,75х1,83х16 цвет дуб', 16, sheet2750], ['ЛДСП 2750х1830х18 категория А', 18, sheet2750],
    ['ЛДСП 2750х1830х18 кат. 1', 18, sheet2750], ['LDSP 2750x1830x16 sort 1', 16, sheet2750], ['ХДФ 2800х2070х3 сорт 1', 3, sheet2800],
    ['ЛДСП 2750х1830х18 сорт 1, плёнка 3 мм', 18, sheet2750], ['ЛДСП 16 мм 2750х1830 х 3 кат.', 16, sheet2750],
    // what it is sold by: the name says no other thickness
    ['ЛДСП 2750х1830х18 шт', 18, sheet2750], ['LDSP 2750x1830x16 dona', 16, sheet2750], ['ЛДСП 2750х1830х18 уп', 18, sheet2750], ['ЛДСП 2750х1830х16 (1 шт)', 16, sheet2750],
    ['Столешница 3050x600x38 шт', 38, { length: 3050, width: 600 }], ['ЛДСП 2440х1220х10 шт', 10, sheet2440], ['ЛДСП 2750х1830х18 шт, кромка 22 мм', 18, sheet2750],
    ['ЛДСП 18 мм 2750х1830х18 шт', 18, sheet2750], ['ЛДСП 16/18 мм 2440х1220х10 лист', null, sheet2440],
    // no board is 1 or 2, whatever they are
    ['ЛДСП 2750х1830х2 шт', null, sheet2750], ['ЛДСП 2750х1830х2 сорт', null, sheet2750], ['ЛДСП 2750х1830х1 цвет', null, sheet2750], ['ЛДСП 2440х1220х10 шт 18 мм', 18, sheet2440],
  ])('sheet %s: a word after its thickness', (name, t, size) => {
    expect(sheetThickness(name)).toBe(t)
    expect(sheetSize(name)).toEqual(size)
    expect(sheetThickness(`${name} · Mebel Market 24`)).toBe(t)
  })

  // the shop's own names, as in the seeded catalogue
  it.each([
    ['ЛДСП EXTRAVERT Дуб Коломенский пряный 16x2070x2800', 16, 2800], ['ЛДСП EXTRAVERT Фиолетовый зимний M.706.S01', null, null],
    ['ЛДСП EXTRAVERT Белый воздушный "Шагрень" 16x2070x2800', 16, 2800],
    ['ХДФ Нешлифованная Kastamonu 2800х2070х3мм', 3, 2800], ['ХДФ Белый Шлифованный Kastamonu 3Х2800Х2070', 3, 2800],
    ['ХДФ Белый Шлифованный Kastamonu 2,5Х2800Х2070', 2.5, 2800], ['ХДФ Шлифованный Kastamonu 2800Х2070Х3мм', 3, 2800],
    ['ХДФ лакированная 2500х2070х3мм Белый', 3, 2500],
    ['МДФ ЛАМ (F)16X2070X2800 ДС Б МАТ DUZ FSC (1лист=5,796м2) Kastamonu', 16, 2800],
    ['МДФ ЛАМ (2BM) 16X2070X2800 ОС БМ DUZ E1 (1лист=5,796м2) Kastamonu', 16, 2800],
    ['МДФ ЛАМ (FM) 19X2070X2800 ОС БМ DUZ E1 Kastamonu', 19, 2800], ['МДФ ЛАМ (FM) 18X2070X2800 ОС БМ DUZ E1 Kastamonu', 18, 2800],
    ['МДФ ЛАМ 16 х 2070 х 2800 ДС БМ DUZ E1 F02 (1лист=5,796м2) Kastamonu', 16, 2800],
  ])('shop sheet %s', (name, t, length) => {
    // the page adds the store's name
    expect(sheetThickness(`${name} · Mebel Market 24`)).toBe(t)
    expect(sheetSize(`${name} · Mebel Market 24`)).toEqual(length && { length, width: 2070 })
  })
  it.each([
    ['Кромка мебельная P105 (Сливовый) Дэмсон ( EVOGLOSS) 0.80x22 мм', 0.8], ['Кромка мебельная P100 БЕЛЫЙ ГЛЯНЦЕВЫЙ ( EVOGLOSS) 2x22 мм', 2],
    ['Кромка мебельная P013 МАТОВЫЙ СВЕТЛО-СЕРЫЙ (EVOGLOSS) 2x22 мм', 2],
  ])('shop band %s', (name, t) => expect(bandThickness(`${name} · Mebel Market 24`)).toBe(t))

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

describe('a name that says no thickness we can trust', () => {
  it('sides in metres: a board set to 16 stays one sheet at its price, with no warning', () => {
    const shop: Catalog = { b: { name: 'ЛДСП Белый 2,75х1,83х16', price: 100_000 } }
    const p = newProject('x')
    p.defaults.board = { materialId: 'b', thickness: 16 }
    p.cabinets[0].drawers = 3
    const r = run(p, shop)
    expect(r.warnings.map((w) => w.code).filter((c) => c === 'thickness_board' || c === 'drawer_board')).toEqual([])
    const boards = r.nesting.filter((n) => n.material === 'board')
    expect(boards.map((n) => [n.materialId, n.thickness, n.sheet])).toEqual([['b', 16, { length: 2750, width: 1830 }]])
  })

  it('an article number with a slash sets nothing', () => {
    for (const name of ['Кромка 15/1 Дуб', 'Кромка P100/2 Белый', 'Кромка ПВХ 0,4/2 мм']) expect(thicknessOfBand(name), name).toBeNull()
    expect(thicknessOfSheet('board', 'ЛДСП 16/18 мм белый')).toBeNull()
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
  it.each(['LDSP 2440×1220×18 mm', 'LDSP 18 mm 2,44 × 1,22 m', 'LDSP 18 mm 2 440 × 1 220 mm'])('a part of 2500 mm does not fit on %s, and it says so', (name) => {
    const p = newProject('x')
    p.defaults.board = { materialId: 'b', thickness: 18 }
    p.cabinets = []
    p.freeParts = [{ ...newFreePart('F1'), material: 'board', length: 2500, width: 500 }]
    const r = run(p, { b: { name, price: 1 } })
    expect(r.nesting.map((n) => [n.sheet, n.unplaced.length])).toEqual([[{ length: 2440, width: 1220 }, 1]])
    expect(r.warnings.map((w) => w.code)).toContain('part_exceeds_sheet')
  })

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
