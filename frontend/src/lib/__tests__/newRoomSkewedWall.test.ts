/**
 * A room added through a wall of a room that is TURNED against the flat's
 * axes — a hand-drawn room in the phone app (saved with its real vertices,
 * `room_plan_handoff.dart`) or a scan.
 *
 * Tester, 2026-12-03 (iPhone, prod): the new «Xona» landed across «Mening
 * xonam» at an angle, walls cutting through each other, and «Siljitish
 * rejimi» could not move it. The new room is always an axis-aligned
 * rectangle; it was centred one wall thickness beyond the tapped wall's
 * MIDPOINT, which for a slanted wall leaves the far corner of that wall well
 * inside the new room. Move mode then found no neighbour to slide along — the
 * footprints overlapped — so nothing moved.
 */
import { describe, it, expect } from 'vitest'
import { wallAnchorOf, newRoomCentreFromWall, newRoomReach } from '../newRoomFromWall'
import { flatBoxOf, flatOutlineOf, overlappingRooms } from '../flatBoxes'
import { slideAxisAgainst, slideTo } from '../slideRoom'
import type { RoomGeometry } from '@/store/roomStore'

/** A W x D rectangle (mm) turned by `deg` about its corner, as a drawn room. */
function turnedRoom(wMm: number, dMm: number, deg: number): RoomGeometry {
  const t = (deg * Math.PI) / 180
  const c = Math.cos(t), s = Math.sin(t)
  const base: [number, number][] = [[0, 0], [wMm, 0], [wMm, dMm], [0, dMm]]
  const verts = base.map(([x, z]) => [3000 + x * c - z * s, 1000 + x * s + z * c] as [number, number])
  return {
    vertices: verts,
    walls: verts.map((_, i) => ({
      id: String(i),
      length: Math.hypot(verts[(i + 1) % 4][0] - verts[i][0], verts[(i + 1) % 4][1] - verts[i][1]),
      elements: [],
    })),
  } as unknown as RoomGeometry
}

/** The new room as the store holds it: a legacy rectangle, millimetres. */
function newRoom(wMm: number, dMm: number): RoomGeometry {
  return {
    walls: [
      { id: 'A', length: wMm, elements: [] },
      { id: 'B', length: dMm, elements: [] },
      { id: 'C', length: wMm, elements: [] },
      { id: 'D', length: dMm, elements: [] },
    ],
  } as unknown as RoomGeometry
}

const ADDED = { widthM: 3.5, depthM: 3 }
const THICKNESS_M = 0.2

describe('a room added through a wall of a turned room', () => {
  for (const deg of [10, 20, 35, 45]) {
    for (const wallId of ['0', '1', '2', '3']) {
      it(`does not run into it (turned ${deg}°, wall ${wallId})`, () => {
        const old = turnedRoom(4000, 3500, deg)
        const wall = wallAnchorOf(old, wallId)!
        const pos = newRoomCentreFromWall({ x: 0, z: 0 }, wall, ADDED, THICKNESS_M, old)
        const fresh = newRoom(3500, 3000)
        expect(overlappingRooms([
          flatOutlineOf('old', old, 0, 0),
          flatOutlineOf('new', fresh, pos.x, pos.z),
        ])).toEqual([])
      })

      it(`can be slid along it in move mode (turned ${deg}°, wall ${wallId})`, () => {
        const old = turnedRoom(4000, 3500, deg)
        const wall = wallAnchorOf(old, wallId)!
        const pos = newRoomCentreFromWall({ x: 0, z: 0 }, wall, ADDED, THICKNESS_M, old)
        const boxes = [flatBoxOf('old', old, 0, 0), flatBoxOf('new', newRoom(3500, 3000), pos.x, pos.z)]
        const me = boxes[1]
        const slide = slideAxisAgainst(me, boxes)
        expect(slide).not.toBeNull()
        const c = slide!.axis === 'x' ? me.cx : me.cz
        // Half a metre either way: at least one of them is free floor.
        const moved = [c - 0.5, c + 0.5]
          .map((to) => slideTo(me, slide!, to, boxes, { snap: false }))
          .filter((m) => m && (slide!.axis === 'x' ? m.cx : m.cz) !== c)
        expect(moved.length).toBeGreaterThan(0)
      })
    }
  }

  it('says the new room does not meet a slanted wall, so no door is cut into it', () => {
    const old = turnedRoom(4000, 3500, 35)
    expect(newRoomReach(old, wallAnchorOf(old, '1')!, ADDED).flush).toBe(false)
  })
})

describe('a room added through a wall of a room square to the flat', () => {
  it('still lands one wall thickness beyond that wall, flush', () => {
    const square = turnedRoom(4000, 3500, 0)
    const east = wallAnchorOf(square, '1')!
    expect(newRoomReach(square, east, ADDED)).toEqual({ reachM: 2, flush: true })
    const pos = newRoomCentreFromWall({ x: 0, z: 0 }, east, ADDED, THICKNESS_M, square)
    expect(pos.x).toBeCloseTo(2 + 0.2 + 1.75, 6)
    expect(pos.z).toBeCloseTo(0, 6)
  })

  it('is pushed past an L-shaped room\'s arm it would otherwise run into', () => {
    // 6 x 6 m with the north-east 3 x 3 m cut away. The notch's south wall
    // (z = 3, x 3..6) faces north; a 4 m wide room through it would run into
    // the L's west arm, which reaches up to z = 0.
    const L = {
      vertices: [[0, 0], [3000, 0], [3000, 3000], [6000, 3000], [6000, 6000], [0, 6000]],
      walls: [3000, 3000, 3000, 3000, 6000, 6000].map((length, i) => ({ id: String(i), length, elements: [] })),
    } as unknown as RoomGeometry
    const notch = wallAnchorOf(L, '2')!
    expect(notch.side).toBe('north')
    const wide = { widthM: 4, depthM: 3 }
    const pos = newRoomCentreFromWall({ x: 0, z: 0 }, notch, wide, THICKNESS_M, L)
    expect(overlappingRooms([
      flatOutlineOf('L', L, 0, 0),
      flatOutlineOf('new', newRoom(4000, 3000), pos.x, pos.z),
    ])).toEqual([])
    // ...while one narrow enough for the notch still sits in it, flush.
    const narrow = { widthM: 2.5, depthM: 3 }
    expect(newRoomReach(L, notch, narrow).flush).toBe(true)
  })
})
