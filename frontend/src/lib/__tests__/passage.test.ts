/**
 * The way through a room (tahlil 15): whatever the AI designer lays out, a way at least 60 cm wide is
 * left from every door into the room and between the doors, even when that leaves a piece out.
 */
import { describe, it, expect } from 'vitest'
import type { RoomGeometry, WallElement } from '@/store/roomStore'
import { roomModel, type Rect } from '../aiDesignLayout'
import type { Piece } from '../furnitureGroups'
import { layoutFurniture } from '../furnitureLayout'
import type { FurnitureRole } from '../furnitureRole'
import { doorEntries, MIN_PASSAGE, passageOpen } from '../walkway'

const door = (id: string, position: number, width = 900): WallElement =>
  ({ id, type: 'eshik', width, height: 2100, sill_height: 0, position, positionAuto: false }) as WallElement

const box = (W: number, D: number, open: Partial<Record<'A' | 'B' | 'C' | 'D', WallElement[]>> = {}): RoomGeometry => ({
  walls: [
    { id: 'A', length: W, elements: open.A ?? [] }, { id: 'B', length: D, elements: open.B ?? [] },
    { id: 'C', length: W, elements: open.C ?? [] }, { id: 'D', length: D, elements: open.D ?? [] },
  ],
}) as RoomGeometry

const rect = (x: number, z: number, w: number, d: number): Rect => ({ x, z, w, d, rotation: 0 })
const piece = (id: string, role: FurnitureRole, w: number, d: number, tall = false): Piece => ({ id, name: id, role, w, d, tall })
const solids = (placed: Array<{ piece: Piece; rect: Rect }>) => placed.filter((p) => p.piece.role !== 'rug').map((p) => p.rect)

describe('passageOpen', () => {
  it('is 60 cm', () => {
    expect(MIN_PASSAGE).toBe(0.6)
  })

  it('an empty walk-through room is open; a bar from wall to wall between its doors closes it', () => {
    // 4 x 3 m, a door at each short end (walls B and D).
    const m = roomModel(box(4000, 3000, { B: [door('b', 1500)], D: [door('d', 1500)] }))
    expect(doorEntries(m)).toHaveLength(2)
    expect(passageOpen(m, [])).toBe(true)
    expect(passageOpen(m, [rect(0, 0, 0.4, 3.2)])).toBe(false)
  })

  it('a gap of 70 cm between two pieces is a way through, one of 40 cm is not', () => {
    const m = roomModel(box(4000, 3000, { B: [door('b', 1500)], D: [door('d', 1500)] }))
    // Two blocks across the room at x = 0 leaving a gap round z = 0.
    const gap = (g: number) => [rect(0, -(1.5 + g / 2) / 2 - g / 4, 0.4, 1.5 - g / 2), rect(0, (1.5 + g / 2) / 2 + g / 4, 0.4, 1.5 - g / 2)]
    expect(passageOpen(m, gap(0.7))).toBe(true)
    expect(passageOpen(m, gap(0.4))).toBe(false)
  })

  it('a piece standing in the step inside a door closes it, even in a room with one door', () => {
    const m = roomModel(box(4000, 3000, { A: [door('a', 500)] }))
    const [e] = doorEntries(m)
    expect(passageOpen(m, [])).toBe(true)
    expect(passageOpen(m, [rect(e[0], e[1], 1.6, 1.6)])).toBe(false)
  })

  it('a room with no door always passes', () => {
    expect(passageOpen(roomModel(box(3000, 3000)), [rect(0, 0, 2.8, 2.8)])).toBe(true)
  })
})

describe('layoutFurniture keeps the way through', () => {
  it('a 3 x 1.4 m walk-through hall: the 2.3 m sofa would leave 45 cm, so it is left out and named', () => {
    const model = roomModel(box(3000, 1400, { B: [door('b', 700, 800)], D: [door('d', 700, 800)] }))
    const { placed, dropped } = layoutFurniture([piece('Divan', 'sofa', 2.3, 0.95)], model, 'mehmonxona', [])
    expect(placed).toEqual([])
    expect(dropped).toEqual([{ name: 'Divan', count: 1 }])
  })

  it('the user\'s own furniture already closing the way does not shut every piece out', () => {
    const model = roomModel(box(5000, 3000, { B: [door('b', 1500)], D: [door('d', 1500)] }))
    const own = rect(0, 0, 0.5, 2.9) // across the room: the doors were apart before the AI came
    const { placed } = layoutFurniture([{ ...piece('Shkaf', 'wardrobe', 1.2, 0.6), tall: true }], model, 'mehmonxona', [own])
    expect(placed.some((p) => p.piece.role === 'wardrobe')).toBe(true)
  })

  const ROOMS: Array<[string, RoomGeometry]> = [
    ['4 x 3, doors on B and D', box(4000, 3000, { B: [door('b', 1500)], D: [door('d', 1500)] })],
    ['3.2 x 2.6, doors on A and C', box(3200, 2600, { A: [door('a', 800)], C: [door('c', 2400)] })],
    ['4.5 x 3.6, a door on every wall', box(4500, 3600, { A: [door('a', 1800)], B: [door('b', 1300)], C: [door('c', 1800)], D: [door('d', 1300)] })],
    ['2.8 x 2.4, one door', box(2800, 2400, { A: [door('a', 600)] })],
    ['3.5 x 2.2, doors on A and B', box(3500, 2200, { A: [door('a', 2800)], B: [door('b', 1100)] })],
  ]
  const PLANS: Array<[string, string, Piece[]]> = [
    ['living room', 'mehmonxona', [
      piece('sofa', 'sofa', 2.3, 0.95), piece('coffee', 'coffee_table', 1.0, 0.6), piece('arm', 'armchair', 0.75, 0.75),
      piece('table', 'dining_table', 1.4, 0.8), piece('chair', 'dining_chair', 0.45, 0.5), piece('wardrobe', 'wardrobe', 1.2, 0.6, true),
    ]],
    ['bedroom', 'yotoqxona', [
      piece('bed', 'bed', 1.6, 2.1), piece('ns', 'nightstand', 0.45, 0.4), piece('ns', 'nightstand', 0.45, 0.4),
      piece('wardrobe', 'wardrobe', 1.2, 0.6, true), piece('desk', 'desk', 1.2, 0.6), piece('dchair', 'desk_chair', 0.5, 0.5),
    ]],
  ]
  for (const [roomName, geometry] of ROOMS) {
    for (const [planName, roomType, pieces] of PLANS) {
      it(`${roomName}, a ${planName}: every door still reaches every other through 60 cm`, () => {
        const model = roomModel(geometry)
        const { placed } = layoutFurniture(pieces, model, roomType, [])
        expect(passageOpen(model, solids(placed))).toBe(true)
      })
    }
  }
})
