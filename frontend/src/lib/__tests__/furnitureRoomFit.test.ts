import { describe, it, expect } from 'vitest'
import { catalogLamps, fitsCatalogRoom, mebelForRoom } from '../furnitureRoomFit'
import { inferRole } from '../furnitureRole'
import { roomTypeFor } from '../furnitureTypes'
import { catalogRoomType } from '../roomType'
import type { CatalogFurniture } from '@/lib/api'

const item = (name: string, category: string, room_type: string | null) =>
  ({ id: name, name_uz: name, category, room_type } as CatalogFurniture)

describe('fitsCatalogRoom: which catalog pieces a room offers', () => {
  it("a piece filed under the room is offered there, and not in another room", () => {
    expect(fitsCatalogRoom(item('Vanna 5', 'boshqa', 'hammom'), 'hammom')).toBe(true)
    expect(fitsCatalogRoom(item('Vanna 5', 'boshqa', 'hammom'), 'mehmonxona')).toBe(false)
  })

  it('a piece with no room of its own goes where what it is for belongs (prod 2026-11-07: desks in the bathroom)', () => {
    expect(fitsCatalogRoom(item('Стол Nord', 'stol', null), 'hammom')).toBe(false)
    expect(fitsCatalogRoom(item('Стеллаж Aurora', 'shkaf', null), 'hammom')).toBe(false)
    expect(fitsCatalogRoom(item('Стол Nord', 'stol', null), 'mehmonxona')).toBe(true)
    expect(fitsCatalogRoom(item('Стеллаж Aurora', 'shkaf', null), 'yotoqxona')).toBe(true)
    expect(fitsCatalogRoom(item('Диван Лофт', 'divan', null), 'oshxona')).toBe(false)
    expect(fitsCatalogRoom(item('Обеденный стул ERGO Jardin', 'stul', null), 'oshxona')).toBe(true)
  })

  it('a rug or a decorative piece with no room suits every room', () => {
    for (const room of ['mehmonxona', 'oshxona', 'yotoqxona', 'hammom']) {
      expect(fitsCatalogRoom(item('Gilam 1', 'gilam', null), room)).toBe(true)
      expect(fitsCatalogRoom(item("O'simlik", 'dekor', null), room)).toBe(true)
    }
  })
})


describe('fitsCatalogRoom: plumbing fixtures with no room of their own', () => {
  it('a bathtub goes to the bathroom only; a sink to the kitchen too', () => {
    expect(fitsCatalogRoom(item('Vanna 1', 'boshqa', null), 'hammom')).toBe(true)
    expect(fitsCatalogRoom(item('Vanna 1', 'boshqa', null), 'mehmonxona')).toBe(false)
    expect(fitsCatalogRoom(item('Rakovina 3', 'boshqa', null), 'oshxona')).toBe(true)
    expect(fitsCatalogRoom(item('Unitaz', 'boshqa', null), 'oshxona')).toBe(false)
  })
})

describe('a kitchen set with no room of its own', () => {
  it('is offered in a kitchen and nowhere else', () => {
    expect(fitsCatalogRoom(item('Кухонный гарнитур Мила', 'boshqa', null), 'oshxona')).toBe(true)
    expect(fitsCatalogRoom(item('Кухонный гарнитур Мила', 'boshqa', null), 'mehmonxona')).toBe(false)
    expect(fitsCatalogRoom(item('Кухонный гарнитур Мила', 'boshqa', null), 'hammom')).toBe(false)
  })
})

describe('the seller types of #552: each where it belongs (audit 2026-12-12)', () => {
  /** A seller model as the form files it: the room from its type. */
  const seller = (name: string, category: 'oshxona' | 'karavot' | 'hammom' | 'ofis' | 'bolalar' | 'boshqa') =>
    item(name, category, roomTypeFor(category))
  /** The room kinds a piece is offered in (Mebel, the room's own pieces). */
  const KINDS = ['mehmonxona', 'yotoqxona', 'bolalar', 'oshxona', 'kabinet', 'ofis', 'sinf', 'hammom', 'dahliz'] as const
  const offeredIn = (f: CatalogFurniture) =>
    KINDS.filter((k) => mebelForRoom([f], catalogRoomType(k)!, k).length > 0)

  it('an office piece: the study, the office, the classroom, the living room and the bedroom; not the kitchen, bathroom or hallway', () => {
    expect(offeredIn(seller('Ofis stoli Pro', 'ofis'))).toEqual(['mehmonxona', 'yotoqxona', 'bolalar', 'kabinet', 'ofis', 'sinf'])
    expect(offeredIn(seller('Model X', 'ofis'))).toEqual(['mehmonxona', 'yotoqxona', 'bolalar', 'kabinet', 'ofis', 'sinf'])
  })

  it("a children's piece: the children's room only, and first there", () => {
    expect(offeredIn(seller('Model X', 'bolalar'))).toEqual(['bolalar'])
    const bed = item('Karavot 1', 'karavot', 'yotoqxona')
    expect(mebelForRoom([bed, seller('Model X', 'bolalar')], 'yotoqxona', 'bolalar').map((f) => f.name_uz)).toEqual(['Model X', 'Karavot 1'])
  })

  it("an office piece comes first in an office", () => {
    const sofa = item('Divan 1', 'divan', null)
    expect(mebelForRoom([sofa, seller('Model X', 'ofis')], 'mehmonxona', 'ofis').map((f) => f.name_uz)).toEqual(['Model X', 'Divan 1'])
  })

  it('kitchen, bedroom and bathroom pieces: their own room only', () => {
    expect(offeredIn(seller('Model X', 'oshxona'))).toEqual(['oshxona'])
    expect(offeredIn(seller('Model X', 'karavot'))).toEqual(['yotoqxona', 'bolalar'])
    // A bathroom cabinet is furniture (a shelf), not a fixture: Mebel offers it in the bathroom.
    expect(offeredIn(seller('Model X', 'hammom'))).toEqual(['hammom'])
  })

  it('a generic office, kitchen or bathroom piece has a role, not decor', () => {
    expect(inferRole('ofis', 'Model X')).toBe('desk')
    expect(inferRole('oshxona', 'Model X')).toBe('shelf')
    expect(inferRole('hammom', 'Model X')).toBe('shelf')
    expect(inferRole('ofis', 'Ofis stuli Boss')).toBe('desk_chair')
  })

  it('the old catalog is offered as before', () => {
    expect(offeredIn(item('Обеденный стол Nord', 'stol', null))).toEqual(['mehmonxona', 'oshxona', 'kabinet', 'ofis', 'sinf'])
    expect(offeredIn(item("O'simlik", 'dekor', null))).toEqual([...KINDS])
  })
})

describe('catalogLamps: the floor lamps', () => {
  const lamp = (id: string, placement: 'pol' | 'devor' | 'shift' | null) =>
    ({ id, name_uz: id, category: 'lampa', placement, glb_url: '/m.glb' }) as unknown as CatalogFurniture
  it('a torshir is a floor lamp, as a lamp of no placement is', () => {
    expect(catalogLamps([lamp('t', 'pol'), lamp('q', 'shift'), lamp('b', 'devor'), lamp('n', null)], 'pol').map((f) => f.id)).toEqual(['t', 'n'])
  })
})
