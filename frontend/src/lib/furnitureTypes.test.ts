import { describe, it, expect } from 'vitest'
import { FURNITURE_TYPES, roomTypeFor } from './furnitureTypes'

describe('furniture types (seller categories 2026-12-12)', () => {
  it('lists the 11 types in the order sellers see them', () => {
    expect(FURNITURE_TYPES).toEqual([
      'oshxona', 'karavot', 'divan', 'stol', 'stul', 'shkaf', 'bolalar', 'ofis', 'hammom', 'lampa', 'boshqa',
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
