import { describe, it, expect } from 'vitest'
import { inferRole, isKitchenSet, isRole, placementRole, ROLE_GROUP } from '../furnitureRole'

describe('furniture roles', () => {
  it.each([
    ['boshqa', 'Jun gilam', 'rug'], ['stol', 'Jurnal stoli', 'coffee_table'],
    ['boshqa', 'TV tumba', 'tv_unit'], ['stol', 'Tumbochka', 'nightstand'],
    ['stol', 'Yozuv stoli', 'desk'], ['divan', 'Kreslo Milano', 'armchair'],
    ['shkaf', 'Garderob', 'wardrobe'], ['shkaf', 'Kitob javoni', 'shelf'],
    ['divan', 'Divan Roma', 'sofa'], ['karavot', 'Karavot', 'bed'],
    ['stol', 'Ovqat stoli', 'dining_table'], ['stul', 'Stul', 'dining_chair'],
    ['boshqa', 'Puf', 'decor'],
    ['stul', 'Ish stuli', 'desk_chair'], ['stul', 'Office chair', 'desk_chair'],
    ['kreslo', 'Kompyuter stuli', 'desk_chair'], ['stul', 'Офисное кресло', 'desk_chair'],
    ['divan', 'Kreslo', 'armchair'],
    ['stol', 'Компьютерный стол', 'desk'], ['kreslo', 'Компьютерное кресло', 'desk_chair'],
    ['stul', 'Офисный стул', 'desk_chair'],
    // "ovqatlanish" ends in "ish": a dining chair or table is not a desk chair or desk
    ['stul', 'KLEIN ovqatlanish stuli', 'dining_chair'], ['stol', 'NARVI ovqatlanish stoli — oq', 'dining_table'],
    ['stul', 'Ish stuli Pro', 'desk_chair'], ['stol', 'Ish stoli', 'desk'],
    // Russian catalogue names: without these a shelf or wardrobe fell through to decor
    ['boshqa', 'Стеллаж', 'shelf'], ['boshqa', 'СТЕЛЛАЖ металлический', 'shelf'], ['boshqa', 'Комод', 'shelf'],
    ['boshqa', 'Витрина', 'shelf'], ['boshqa', 'Шкаф', 'wardrobe'], ['boshqa', 'Шкаф-купе', 'wardrobe'],
    ['boshqa', 'Гардероб', 'wardrobe'], ['boshqa', 'Кресло дизайнерское', 'armchair'],
    ['boshqa', 'Тумбочка', 'nightstand'], ['boshqa', 'Прикроватная тумба', 'nightstand'],
    ['boshqa', 'ТВ-тумба', 'tv_unit'], ['boshqa', 'Тумба под телевизор', 'tv_unit'], ['boshqa', 'Стойка ТВ', 'tv_unit'],
    ['boshqa', 'Журнальный столик', 'coffee_table'], ['boshqa', 'Кофейный стол', 'coffee_table'],
    ['boshqa', 'Ковёр шерстяной', 'rug'], ['boshqa', 'Ковер', 'rug'], ['boshqa', 'Ковры', 'rug'],
    ['stol', 'Письменный стол', 'desk'],
    // "тв" only as a word: a hard pouf is decor, not a TV stand
    ['boshqa', 'Твёрдый пуф', 'decor'], ['boshqa', 'Пуф', 'decor'],
    // Russian "Стол <name>": a shop's office desk (Loftbek); a dining table says "обеденный" or "кухонный"
    ['stol', 'Стол Axis', 'desk'],
    ['stol', 'Стол Nord', 'desk'],
    ['stol', 'Стол RS-3 (Rombik)', 'desk'],
    ['stol', 'Стол 1927', 'desk'],
    ['stol', 'СТОЛ GOODZONE', 'desk'],
    ['stol', 'Стол', 'desk'],
    ['stol', 'Офисный стол', 'desk'],
    ['stol', 'Рабочий стол Loft', 'desk'],
    ['stol', 'Стол обеденный Maria', 'dining_table'],
    ['stol', 'Обеденный стол, DTA-04', 'dining_table'],
    ['stol', 'Раскладной обеденный стол', 'dining_table'],
    ['stol', 'Кухонный стол', 'dining_table'],
    ['stol', 'Стол кухонный Oslo', 'dining_table'],
    // a hyphenated "Стол-..." is a folding / transforming table, not a desk
    ['stol', 'Стол-книжка', 'dining_table'],
    ['stol', 'Стол журнальный Lunar', 'coffee_table'],
    // a meeting table seats people round it, as a dining table does
    ['stol', 'Переговорный стол №1', 'dining_table'],
    // a bare Latin name has nothing to go on: the category decides
    ['stol', 'Horizon', 'dining_table'],
    ['stul', 'Стул Axis', 'dining_chair'],
    // a shkaf with a bare model name (Loftbek): the category makes it storage, open shelving by default
    ['shkaf', 'LOFT', 'shelf'],
    ['shkaf', 'Practical PRO', 'shelf'],
    ['shkaf', 'Quadro', 'shelf'],
    // the name still decides when it says what the piece is
    ['shkaf', 'Шкаф Quadro', 'wardrobe'],
    ['shkaf', 'Kiyim shkafi', 'wardrobe'],
  ])('%s / %s is %s', (category, name, role) => {
    expect(inferRole(category, name)).toBe(role)
  })

  it('copes with a missing category', () => {
    expect(inferRole(null, 'Puf')).toBe('decor')
    expect(inferRole(undefined, 'Divan')).toBe('decor')
  })

  it('groups roles', () => {
    expect(ROLE_GROUP.dining_chair).toBe('dining')
    expect(ROLE_GROUP.rug).toBe('extra')
  })

  it('isRole accepts only the 20 roles (15 furniture, 5 plumbing)', () => {
    expect(Object.keys(ROLE_GROUP)).toHaveLength(20)
    expect(isRole('sofa')).toBe(true)
    expect(isRole('throne')).toBe(false)
    expect(isRole(3)).toBe(false)
  })
})

describe('plumbing fixture roles (spec 2026-11-08: the shop files them all under "boshqa")', () => {
  it.each([
    ['Vanna 1', 'bathtub'], ['Ванна акриловая', 'bathtub'], ['Bathtub', 'bathtub'],
    ['Rakovina 3', 'sink'], ['Раковина', 'sink'], ['Umivalnik', 'sink'],
    ['Unitaz', 'toilet'], ['Унитаз', 'toilet'],
    ['Dush 2', 'shower'], ['Душевая кабина', 'shower'],
    ['Bide', 'bidet'], ['Биде', 'bidet'],
  ])('%s is a %s', (name, role) => {
    expect(inferRole('boshqa', name)).toBe(role)
  })

  it('a bathroom cabinet is not a bathtub, and a Monday is not a shower', () => {
    expect(inferRole('shkaf', 'Шкаф для ванной комнаты')).not.toBe('bathtub')
    expect(inferRole('shkaf', 'Vanna shkafi')).not.toBe('bathtub')
    expect(inferRole('boshqa', 'Dushanba stoli')).not.toBe('shower')
  })

  it('the five sit in the plumbing group', () => {
    for (const r of ['bathtub', 'sink', 'toilet', 'shower', 'bidet'] as const) expect(ROLE_GROUP[r]).toBe('plumbing')
  })
})

describe('plumbing roles: accessories and cabinets are not fixtures (final review)', () => {
  it.each([
    'Тумба под раковину', 'Шкаф под раковину', 'Rakovina tumbasi', 'Sink cabinet', 'Vanna pardasi', 'Vanna gilamchasi',
    'Vanna uchun oyna', 'Dush boshi', "Unitaz qopqog'i", 'Ёршик для унитаза', 'Toilet paper holder', 'Зеркало для раковины',
  ])('%s is not a fixture', (name) => {
    expect(['bathtub', 'sink', 'toilet', 'shower', 'bidet']).not.toContain(inferRole('boshqa', name))
  })
  it('a kitchen sink by its usual names is a sink', () => {
    expect(inferRole('boshqa', 'Мойка кухонная')).toBe('sink')
    expect(inferRole('boshqa', 'Oshxona moykasi')).toBe('sink')
    expect(inferRole('boshqa', 'Dush kabina 90x90')).toBe('shower')
  })
})

describe('isKitchenSet (kitchen QA 2026-11-18)', () => {
  it('a kitchen set by its name, in Uzbek, Russian and English', () => {
    for (const n of ["Oshxona to'plami 2", 'Oshxona garnituri', 'Кухонный гарнитур Лана', 'Гарнитур', 'Kitchen set Nova'])
      expect(isKitchenSet(n)).toBe(true)
  })
  it('not a kitchen chair, table or a bathroom set', () => {
    for (const n of ['FITZ KIDS oshxona stuli', 'Stol va stul', "Hammom to'plami", 'Kitchen chair', null, ''])
      expect(isKitchenSet(n)).toBe(false)
  })
})

describe('a kitchen set (prod e2e 2026-11-18)', () => {
  it.each([
    ["Oshxona to'plami 1"], ["Oshxona to‘plami 2"], ['Oshxona garnituri Lux'], ['Кухонный гарнитур Мила'],
    ['Kitchen set Nordic'], ["Oshxona to'plami moyka bilan"], ["Oshxona to'plami shkaflar bilan"],
  ])('%s is a kitchen set, not a sink or a wardrobe', (name) => {
    expect(inferRole('boshqa', name)).toBe('kitchen_set')
  })

  it('isKitchenSet and the role agree', () => {
    for (const n of ["Oshxona to'plami 2", 'Oshxona garnituri', 'Кухонный гарнитур Лана', 'Гарнитур', 'Kitchen set Nova', 'Stol va stul', 'Oshxona moykasi'])
      expect(inferRole('boshqa', n) === 'kitchen_set').toBe(isKitchenSet(n))
  })

  it('a lone kitchen cabinet or sink is not one', () => {
    expect(inferRole('boshqa', 'Oshxona moykasi')).toBe('sink')
    expect(inferRole('boshqa', 'Oshxona shkafi')).toBe('wardrobe')
  })
})

describe('placementRole (phone QA 2026-12-06 #6)', () => {
  it.each([
    ['Elektr plita, duxovkali', 'boshqa', 'desk'],
    ['Trelyaj, viktoriancha naqshli', 'boshqa', 'shelf'],
    ['Oshxona bufeti, oq bo\'yalgan', 'shkaf', 'shelf'],
    ['Komod-javon, metall ramali', 'shkaf', 'shelf'],
    ['Puf', 'boshqa', 'decor'],
    ['Plitka namunasi', 'boshqa', 'decor'],
  ])('%s stands as a %s', (name, category, want) => {
    expect(placementRole(inferRole(category, name), name)).toBe(want)
  })

  it('a piece with a role of its own keeps it', () => {
    expect(placementRole('sofa', 'Divan plita')).toBe('sofa')
  })
})
