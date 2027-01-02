/**
 * What a late save of the wizard writes over, and so has to know for its own (Codex's check of 2027-01-02,
 * finding 4): it compared the type, the width, the height and the place of an opening only.
 */
import { describe, expect, it } from 'vitest'
import { measures, sameMeasures } from '@/lib/roomMeasures'

type Geometry = Parameters<typeof measures>[0]['geometry']

const DOOR = { type: 'eshik', width: 0.9, height: 2.05, sill_height: 0, position: 0.5 }
const WINDOW = { type: 'deraza', width: 1.5, height: 1.4, sill_height: 0.9, position: 0.4 }
const RECT = [['A', 4, [DOOR]], ['B', 3, [WINDOW]], ['C', 4, []], ['D', 3, []]] as const
const L_SHAPE: [number, number][] = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 3], [0, 3]]

const rect = (change: object = {}, wall = 0) => ({
  walls: RECT.map(([id, length, elements], i) => ({ id, length, elements: elements.map((e) => ({ ...e, ...(i === wall ? change : {}) })) })),
}) as Geometry
const drawn = (vertices = L_SHAPE, lengths = [4, 2, 2, 1, 2, 3]) => ({
  walls: lengths.map((length, i) => ({ id: `w${i + 1}`, length, elements: [] })), vertices,
}) as Geometry

const same = (a: Geometry, b: Geometry, ceilings = [2.7, 2.7]) =>
  sameMeasures(measures({ ceiling_h: ceilings[0], geometry: a }), measures({ ceiling_h: ceilings[1], geometry: b }))

describe('is another device\'s change', () => {
  it.each([
    ['a sill', { sill_height: 1.1 }, 1], ['a window\'s style', { style_id: 'uch-tavaqali' }, 1], ['its leaves', { sashes: 2 }, 1],
    ['a shop\'s window', { shop_material_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }, 1],
    ['its picture', { shop_photo_url: '/m/1.png' }, 1],
    ['a door\'s kind', { door_kind: 'sliding' }, 0], ['the side it hangs on', { hinge: 'end' }, 0],
    ['the way it opens', { swing: 'out' }, 0], ['how far', { open_angle: 45 }, 0],
    ['a width', { width: 1 }, 0], ['a height', { height: 2.1 }, 0], ['a place', { position: 0.6 }, 0], ['a type', { type: 'balkon' }, 0],
  ] as const)('%s', (_, change, wall) => {
    expect(same(rect(), rect(change, wall))).toBe(false)
  })

  it('one leaf and two, a door a degree further open', () => {
    expect(same(rect({ sashes: 1 }, 1), rect({ sashes: 2 }, 1))).toBe(false)
    expect(same(rect({ open_angle: 45 }), rect({ open_angle: 46 }))).toBe(false)
  })

  it('a wall, a ceiling', () => {
    const longer = rect()!
    longer.walls[2].length = 4.01
    expect(same(rect(), longer)).toBe(false)
    expect(same(rect(), rect(), [2.7, 2.71])).toBe(false)
  })

  it('a corner of a room that is not a rectangle', () => {
    expect(same(drawn(), drawn([[0, 0], [4, 0], [4, 2], [2.5, 2], [2.5, 3], [0, 3]], [4, 2, 1.5, 1, 2.5, 3]))).toBe(false)
    // The same walls, turned the other way at a corner.
    expect(same(drawn(), drawn([[0, 0], [4, 0], [4, 2], [2, 2], [2, 3], [0.5, 2.9]]))).toBe(false)
  })
})

describe('is none', () => {
  it('ids the server gave to openings, and its nulls for what was not sent', () => {
    const nulls = { style_id: null, sashes: null, open_angle: null, door_kind: null, hinge: null, swing: null, shop_material_id: null, shop_photo_url: null }
    const stored = rect({ id: 'e-1', ...nulls })!
    stored.walls[1].elements.forEach((e) => Object.assign(e, { id: 'e-2', ...nulls }))
    expect(same(rect(), stored)).toBe(true)
  })

  it('a sill not sent, which is none', () => {
    const { sill_height: _, ...door } = DOOR
    const sent = rect()!
    sent.walls[0].elements = [door] as never
    expect(same(sent, rect())).toBe(true)
  })

  it('the outline the server adds to four walls', () => {
    expect(same(rect(), { ...rect()!, vertices: [[0, 0], [4, 0], [4, 3], [0, 3]] })).toBe(true)
  })

  it('the lengths of a drawn room, which the server takes from its outline', () => {
    expect(same(drawn(L_SHAPE, [4.0004, 2, 2.3, 1, 2, 3]), drawn())).toBe(true)
  })

  it('rounding: to the millimetre, and a ceiling to the centimetre', () => {
    const fine = rect({ position: 0.50015, width: 0.9004 })!
    fine.walls[0].length = 4.0004
    expect(same(fine, rect())).toBe(true)
    expect(same(rect(), rect(), [2.855, 2.86])).toBe(true)
    expect(same(rect(), rect(), [2.855, 2.85])).toBe(true)
  })

  it('the floor of a scan: a save without one leaves it', () => {
    expect(same(drawn(), { ...drawn()!, floor_polygon: [[0.1, 0.1], [3.9, 0.1], [3.9, 1.9], [0.1, 2.9]] })).toBe(true)
  })
})

it('a room with no walls yet', () => {
  expect(same(null, rect())).toBe(false)
  expect(same(null, null)).toBe(true)
})
