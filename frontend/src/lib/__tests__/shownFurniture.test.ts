import { describe, expect, it } from 'vitest'
import type { PlacedFurniture } from '@/store/types'
import { shownFurniture } from '../shownFurniture'

const piece = (id: string, furniture_id: string, over: Partial<PlacedFurniture> = {}): PlacedFurniture => ({ id, furniture_id, x: 0, y: 0, rotation: 0, ...over })
const sofa = piece('s', 'sofa')
const row = piece('r', 'row', { x: 500, y: 600, rotation: 1 })
const onRow = piece('l', 'lamp', { x: 520, y: 590, rotation: 1, elevationMm: 720, tabletop: { id: 'r', x: 1800, y: -900, rotation: 0.5, dx: 20 } })

describe('shownFurniture', () => {
  it('the very same list when nothing in the room is empty', () => {
    const furniture = [sofa, row]
    expect(shownFurniture({ furniture, emptyMade: [] })).toBe(furniture)
    expect(shownFurniture({ furniture, emptyMade: ['other'] })).toBe(furniture)
  })
  it('leaves the empty ones out, every copy, and the rest as they are', () => {
    const furniture = [sofa, row, { ...row, id: 'r2' }]
    const shown = shownFurniture({ furniture, emptyMade: ['row'] })
    expect(shown).toEqual([sofa])
    expect(shown[0]).toBe(sofa)
    expect(furniture).toHaveLength(3)
  })
  it('what stood on one is on the floor again, where it stood before', () => {
    expect(shownFurniture({ furniture: [row, onRow], emptyMade: ['row'] })).toEqual([piece('l', 'lamp', { x: 1800, y: -900, rotation: 0.5 })])
    const table = piece('t', 'table')
    const onTable = { ...onRow, tabletop: { ...onRow.tabletop!, id: 't' } }
    expect(shownFurniture({ furniture: [row, table, onTable], emptyMade: ['row'] })[1]).toBe(onTable)
  })
  it('the same answer for the same two lists, whatever was asked between', () => {
    const furniture = [sofa, row], a = ['row'], b = ['sofa']
    const first = shownFurniture({ furniture, emptyMade: a })
    expect(shownFurniture({ furniture, emptyMade: b })).toEqual([row])
    expect(shownFurniture({ furniture, emptyMade: a })).toBe(first)
    expect(shownFurniture({ furniture: [...furniture], emptyMade: a })).not.toBe(first)
  })
})
