import { describe, it, expect } from 'vitest'
import { FURNITURE_TYPES, placementFor, roomTypeFor } from './furnitureTypes'

describe('furniture types (seller categories 2026-12-12)', () => {
  it('lists the 15 types in the order sellers see them', () => {
    expect(FURNITURE_TYPES).toEqual([
      'oshxona', 'karavot', 'divan', 'stol', 'stul', 'shkaf', 'bolalar', 'ofis', 'hammom', 'lampa', 'gilam', 'parda', 'maishiy_texnika', 'dekor', 'boshqa',
    ])
  })

  it('derives the room only for kitchen, bedroom and bathroom furniture', () => {
    expect(roomTypeFor('oshxona')).toBe('oshxona')
    expect(roomTypeFor('karavot')).toBe('yotoqxona')
    expect(roomTypeFor('hammom')).toBe('hammom')
    for (const c of ['divan', 'stol', 'stul', 'shkaf', 'bolalar', 'ofis', 'lampa', 'boshqa'] as const) {
      expect(roomTypeFor(c)).toBeNull()
    }
  })
})

describe('placementFor: where a seller model goes, from its type and name (audit 2026-12-12)', () => {
  it('a lamp hangs from the ceiling, unless it is a floor or table lamp, or a sconce', () => {
    expect(placementFor('lampa', 'Qandil Aurora')).toBe('shift')
    expect(placementFor('lampa', 'Люстра Venezia')).toBe('shift')
    expect(placementFor('lampa', 'Yoritgich LED 40')).toBe('shift')
    expect(placementFor('lampa', 'Torshir Arco')).toBe('pol')
    expect(placementFor('lampa', 'Торшер Loft')).toBe('pol')
    expect(placementFor('lampa', 'Настольная лампа')).toBe('pol')
    expect(placementFor('lampa', 'Bra Modern')).toBe('devor')
    expect(placementFor('lampa', 'Бра Классик')).toBe('devor')
  })

  it('a mirror, a mirror cabinet or a hung shelf goes on a wall', () => {
    expect(placementFor('hammom', "Ko'zguli shkaf 60")).toBe('devor')
    expect(placementFor('hammom', 'Oynali shkaf Aqua')).toBe('devor')
    expect(placementFor('boshqa', 'Oyna Round 80')).toBe('devor')
    expect(placementFor('boshqa', 'Зеркало в раме')).toBe('devor')
    expect(placementFor('shkaf', 'Devor javoni Loft')).toBe('devor')
    expect(placementFor('oshxona', 'Osma shkaf 80')).toBe('devor')
    expect(placementFor('shkaf', 'Навесная полка')).toBe('devor')
  })

  it('a wardrobe with mirror doors, a dressing table and a bookcase stand on the floor', () => {
    expect(placementFor('shkaf', 'Oynali shkaf-kupe')).toBe('pol')
    expect(placementFor('shkaf', 'Oynali shkaf Nord')).toBe('pol')
    expect(placementFor('shkaf', 'Шкаф-купе зеркальный')).toBe('pol')
    expect(placementFor('boshqa', 'Trelyaj Venera')).toBe('pol')
    expect(placementFor('shkaf', 'Kitob javoni')).toBe('pol')
  })

  it('a chandelier filed under another type still hangs from the ceiling', () => {
    expect(placementFor('boshqa', 'Qandil Crystal')).toBe('shift')
    expect(placementFor('oshxona', "Orol vityajkasi, shiftga osiladigan")).toBe('shift')
  })

  it('the rest of every type stands on the floor', () => {
    expect(placementFor('parda', 'Luna')).toBe('devor')
    for (const c of FURNITURE_TYPES.filter((t) => t !== 'lampa' && t !== 'parda')) {
      expect(placementFor(c, 'Model 1'), c).toBe('pol')
    }
    expect(placementFor('divan', 'Divan Milano')).toBe('pol')
    expect(placementFor('karavot', 'Karavot Sofia')).toBe('pol')
    expect(placementFor('bolalar', 'Bolalar karavoti')).toBe('pol')
    expect(placementFor('ofis', 'Ofis stoli Pro')).toBe('pol')
  })
})
