/** The plumbing parts a room's estimate prices (backend smeta.FIXTURE_PARTS, 2026-12-14): the Studio
 *  offers a shop pick list for each, in the estimate's own order. */
import { describe, it, expect } from 'vitest'
import { plumbingPartKeys } from '../plumbingParts'

const fx = (role: string, name: string) => ({ role, name })

describe('plumbingPartKeys', () => {
  it('nothing for an empty room', () => {
    expect(plumbingPartKeys({ fixtures: [] })).toEqual([])
  })

  it("a bathroom basin: its mixer, trap and hoses", () => {
    expect(plumbingPartKeys({ fixtures: [fx('sink', 'Rakovina 3')] }))
      .toEqual(['smesitel_rakovina', 'sifon_rakovina', 'podvodka'])
  })

  it('a kitchen sink (placed or the panel\'s own) takes the kitchen mixer and trap', () => {
    expect(plumbingPartKeys({ fixtures: [fx('sink', 'Moyka')], kitchen: true }))
      .toEqual(['smesitel_oshxona', 'sifon_oshxona', 'podvodka'])
    expect(plumbingPartKeys({ fixtures: [], kitchenSinks: 1 }))
      .toEqual(['smesitel_oshxona', 'sifon_oshxona', 'podvodka'])
  })

  it('a bath, a tray, a cabin, a toilet, a wall-hung toilet, a bidet', () => {
    expect(plumbingPartKeys({ fixtures: [fx('bathtub', 'Vanna')] })).toEqual(['smesitel_vanna', 'sifon_vanna'])
    expect(plumbingPartKeys({ fixtures: [fx('shower', 'Dush poddoni')] })).toEqual(['smesitel_dush', 'sifon_dush'])
    expect(plumbingPartKeys({ fixtures: [fx('shower', 'Dush kabinasi 90x90')] })).toEqual(['sifon_dush'])
    expect(plumbingPartKeys({ fixtures: [fx('toilet', 'Unitaz kompakt')] })).toEqual(['gofra_unitaz', 'podvodka'])
    expect(plumbingPartKeys({ fixtures: [fx('toilet', 'Osma unitaz')] })).toEqual(['installyatsiya'])
    expect(plumbingPartKeys({ fixtures: [fx('bidet', 'Bide')] }))
      .toEqual(['smesitel_bide', 'sifon_rakovina', 'podvodka'])
  })

  it('a floor drain takes the place of the tray trap', () => {
    expect(plumbingPartKeys({ fixtures: [fx('shower', 'Dush poddoni')], floorDrain: true }))
      .toEqual(['smesitel_dush', 'trap_pol'])
  })

  it("the machines' taps and traps, after the fixtures' parts", () => {
    expect(plumbingPartKeys({ fixtures: [fx('sink', 'Rakovina')], machines: 1, dishwashers: 1 })).toEqual([
      'smesitel_rakovina', 'sifon_rakovina', 'podvodka', 'kran_kir', 'sifon_kir', 'kran_idish', 'sifon_idish',
    ])
  })

  it('each key once, in the estimate order, however many fixtures', () => {
    expect(plumbingPartKeys({ fixtures: [fx('toilet', 'Unitaz'), fx('sink', 'Rakovina'), fx('sink', 'Rakovina')] }))
      .toEqual(['smesitel_rakovina', 'sifon_rakovina', 'gofra_unitaz', 'podvodka'])
  })
})
