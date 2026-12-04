/**
 * Phone QA 2026-12-03 K9: a model turned only with a two-finger twist, with no button and no hint, and
 * the twist also zoomed the camera. The selected model's card now has a «Burish» button: a quarter
 * turn, by the same rule as the twist (only into room the piece can occupy).
 */
import { describe, it, expect } from 'vitest'
import { turnFurnitureBy, TURN_STEP } from '../furnitureTurn'
import { halfExtentsToBounds, type RoomBounds } from '../furnitureBounds'

const RECT: [number, number][] = [[0, 0], [5000, 0], [5000, 4000], [0, 4000]]
const ROOM: RoomBounds = { W: 5000, D: 4000, inner: RECT, outline: RECT }

describe('turnFurnitureBy', () => {
  it('turns a piece in open floor a quarter turn clockwise, where it stands', () => {
    const r = turnFurnitureBy({ at: { x: 2500, z: 2000 }, half: { w: 600, d: 300 }, rotation: 0, room: ROOM, others: [] })
    expect(r).not.toBeNull()
    expect(r!.rotation).toBeCloseTo(-Math.PI / 2)
    expect(r!.at).toEqual({ x: 2500, z: 2000 })
    expect(TURN_STEP).toBeCloseTo(Math.PI / 2)
  })

  it('shifts a piece off the wall it would turn into, rather than through it', () => {
    // 1.2 x 0.6 m against the top wall: turned, it is 1.2 m deep and has to come 0.3 m into the room.
    const r = turnFurnitureBy({ at: { x: 2500, z: 300 }, half: { w: 600, d: 300 }, rotation: 0, room: ROOM, others: [] })
    expect(r).not.toBeNull()
    expect(r!.at.z).toBeGreaterThanOrEqual(600 - 1)
  })

  it('ignores what the piece already overlaps (a table on a rug still turns)', () => {
    const rug = { at: { x: 2500, z: 2000 }, box: { ...halfExtentsToBounds(1000, 800), rotation: 0 } }
    const r = turnFurnitureBy({ at: { x: 2500, z: 2000 }, half: { w: 600, d: 300 }, rotation: 0, room: ROOM, others: [rug] })
    expect(r?.at).toEqual({ x: 2500, z: 2000 })
  })

  it('refuses a turn there is no room for', () => {
    const tight: [number, number][] = [[0, 0], [1300, 0], [1300, 700], [0, 700]]
    const r = turnFurnitureBy({
      at: { x: 650, z: 350 }, half: { w: 600, d: 300 }, rotation: 0,
      room: { W: 1300, D: 700, inner: tight, outline: tight }, others: [],
    })
    expect(r).toBeNull()
  })
})
