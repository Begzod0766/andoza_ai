/**
 * Move-rooms mode on a phone — prod QA 2026-12-03 (#457), owner: «ha hammasini qil».
 *
 *  1. ❌ a bathroom grew 2.0 → 3.1 m deep while its arrow was dragged: the press landed within
 *     GRAB_M of a blue wall handle. On a phone the mode moves rooms and nothing else — no wall
 *     handles — and where the arrow and a handle both reach (a mouse), the nearer one wins (#458).
 *  2. The view goes top-down over every room when the mode starts (`topDownFraming`).
 *  3. The arrow is longer on a phone and at least 44 pt thick to the finger; the room's chip and
 *     the «Oraliq» field stand off it.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  arrowReach, chipOffset, gapFieldAcross, moveModeHandles, pickMoveGrab, topDownFraming,
  type GrabHandle,
} from '@/lib/moveModeLayout'

// The QA flat: a 2.5 × 2.0 m bathroom east of a 3.5 × 3.0 m kitchen, 200 mm apart.
const kitchen = { id: 'k', cx: 0, cz: 0, w: 3.5, d: 3.0 }
const bath = { id: 'b', cx: 3.5, cz: 0, w: 2.5, d: 2.0 }
// Its four wall handles, 0.3 m in from each wall (RoomSlide's handlePoints).
const handles: GrabHandle[] = [
  { key: 'A', x: 3.5, z: -0.7, axis: 'z' },
  { key: 'B', x: 4.45, z: 0, axis: 'x' },
  { key: 'C', x: 3.5, z: 0.7, axis: 'z' },
  { key: 'D', x: 2.55, z: 0, axis: 'x' },
]

describe('pickMoveGrab', () => {
  it('takes a press on the arrow line as the arrow', () => {
    expect(pickMoveGrab({ x: 3.5, z: 0.2 }, bath, 'z', handles, { grabM: 0.35 }))
      .toEqual({ kind: 'arrow', axis: 'z' })
  })

  it('a press near both the arrow and a wall handle goes to the arrow', () => {
    // Handle C sits on the arrow's line, 0.7 m along; a press 0.45 m along is
    // within GRAB_M of the handle and on the arrow.
    expect(pickMoveGrab({ x: 3.5, z: 0.45 }, bath, 'z', handles, { grabM: 0.35 }))
      .toEqual({ kind: 'arrow', axis: 'z' })
  })

  it('a press on a handle away from the arrow still resizes (desktop)', () => {
    expect(pickMoveGrab({ x: 4.45, z: 0 }, bath, 'z', handles, { grabM: 0.35 }))
      .toEqual({ kind: 'handle', key: 'B', axis: 'x' })
  })

  it('on a phone, a press on where a wall handle would be never resizes the room', () => {
    // The regression: move mode on, the finger lands on the wall handle.
    const phoneHandles = moveModeHandles(true, handles)
    expect(phoneHandles).toEqual([])
    for (const h of handles) {
      const g = pickMoveGrab({ x: h.x, z: h.z }, bath, 'z', phoneHandles, { grabM: 0.35, phone: true })
      expect(g?.kind).not.toBe('handle')
    }
  })

  it('keeps the handles where there is a mouse', () => {
    expect(moveModeHandles(false, handles)).toBe(handles)
  })

  it('a finger-wide grab: up to grabM either side of the line', () => {
    expect(pickMoveGrab({ x: 3.5 + 0.55, z: 0 }, bath, 'z', [], { grabM: 0.6 })?.kind).toBe('arrow')
    expect(pickMoveGrab({ x: 3.5 + 0.55, z: 0 }, bath, 'z', [], { grabM: 0.35 })).toBeNull()
  })

  it('nothing to grab without a selection or an axis', () => {
    expect(pickMoveGrab({ x: 3.5, z: 0 }, null, 'z', handles, { grabM: 0.35 })).toBeNull()
    expect(pickMoveGrab({ x: 3.5, z: 0 }, bath, null, [], { grabM: 0.35 })).toBeNull()
  })
})

// #458's cases (pickMoveTarget there), carried over: a mouse, handles shown.
describe('pickMoveGrab — nearer of arrow and handle wins (#458)', () => {
  // The QA room: 2.5 m along x, 2.0 m deep, moving along x.
  const room = { id: 'r', cx: 0, cz: 0, w: 2.5, d: 2.0 }
  const hs = (r: typeof room): GrabHandle[] => [
    { key: 'A', x: r.cx, z: r.cz - r.d / 2 + 0.3, axis: 'z' },
    { key: 'B', x: r.cx + r.w / 2 - 0.3, z: r.cz, axis: 'x' },
    { key: 'C', x: r.cx, z: r.cz + r.d / 2 - 0.3, axis: 'z' },
    { key: 'D', x: r.cx - r.w / 2 + 0.3, z: r.cz, axis: 'x' },
  ]
  const at = (x: number, z: number) => ({ x, z })
  const arrow = { kind: 'arrow', axis: 'x' }

  it('a press just past the arrow tip moves the room, not the wall behind it', () => {
    // Tip at 0.5 m; wall B's handle at 0.95 m grabs from 0.6 m.
    expect(pickMoveGrab(at(0.7, 0), room, 'x', hs(room))).toEqual(arrow)
    expect(pickMoveGrab(at(-0.7, 0), room, 'x', hs(room))).toEqual(arrow)
  })

  it('a press on the handle itself resizes', () => {
    expect(pickMoveGrab(at(0.95, 0), room, 'x', hs(room))).toEqual({ kind: 'handle', key: 'B', axis: 'x' })
    expect(pickMoveGrab(at(0, 0.7), room, 'x', hs(room))).toEqual({ kind: 'handle', key: 'C', axis: 'z' })
  })

  it('a press in the arrow middle moves the room', () => {
    expect(pickMoveGrab(at(0.1, 0.2), room, 'x', hs(room))).toEqual(arrow)
  })

  it('a press elsewhere is neither', () => {
    expect(pickMoveGrab(at(0.5, 0.5), room, 'x', hs(room))).toBeNull()
  })

  it('on a tiny room the handle can still be grabbed', () => {
    const tiny = { id: 't', cx: 0, cz: 0, w: 1.6, d: 2.0 }
    expect(pickMoveGrab(at(0.5, 0), tiny, 'x', hs(tiny))).toEqual({ kind: 'handle', key: 'B', axis: 'x' })
  })

  it('without an axis only handles answer', () => {
    expect(pickMoveGrab(at(0.7, 0), room, null, hs(room))).toEqual({ kind: 'handle', key: 'B', axis: 'x' })
  })
})

describe('arrowReach', () => {
  it('is longer on a phone, where no wall handles have to be left clear', () => {
    const desk = arrowReach(bath, false)
    const phone = arrowReach(bath, true)
    expect(phone.z).toBeGreaterThan(desk.z)
    // A 2 m wall: the arrow runs most of it, short of the walls themselves.
    expect(2 * phone.z).toBeGreaterThanOrEqual(1.3)
    expect(phone.z).toBeLessThan(bath.d / 2)
  })
})

describe('chipOffset', () => {
  it('moves the room\'s chip off the arrow, away from the neighbour, still inside the room', () => {
    // The bath slides along z against the kitchen to its west.
    const o = chipOffset(bath, { axis: 'z', neighbour: kitchen })
    expect(o.z).toBe(0)
    expect(o.x).toBeGreaterThan(0.4) // clear of a finger-wide arrow
    expect(o.x).toBeLessThan(bath.w / 2) // still over the room
  })

  it('works along x too, towards the side with no neighbour', () => {
    const south = { id: 's', cx: 0, cz: 3.3, w: 3, d: 3 }
    const o = chipOffset(south, { axis: 'x', neighbour: kitchen })
    expect(o.x).toBe(0)
    expect(o.z).toBeGreaterThan(0.4)
  })
})

describe('gapFieldAcross', () => {
  it('stands the «Oraliq» field on the neighbour\'s side, off the shared wall', () => {
    // The partition is at x = 2.0 (kitchen's east wall 1.75, bath's west 2.25); the kitchen is west.
    const at = gapFieldAcross(2.0, -1, kitchen.w / 2)
    expect(at).toBeLessThan(2.0 - 0.4)
    expect(at).toBeGreaterThan(kitchen.cx - kitchen.w / 2) // still over the kitchen
  })
})

describe('topDownFraming', () => {
  const rooms = [kitchen, bath]
  const fov = 50
  const aspect = 375 / 700
  const fromInside = { position: [0.3, 1.5, 0.8] as [number, number, number], target: [0, 1.2, 0] as [number, number, number] }

  it('looks down on the middle of the flat from almost straight above', () => {
    const f = topDownFraming(rooms, fromInside, { heightM: 2.8, fovDeg: fov, aspect })
    // The flat spans x −1.75 … 4.75, z −1.5 … 1.5.
    expect(f.target[0]).toBeCloseTo(1.5)
    expect(f.target[2]).toBeCloseTo(0)
    const dx = f.position[0] - f.target[0], dz = f.position[2] - f.target[2]
    const up = f.position[1] - f.target[1]
    // Steeper than the orbit's 0.08 rad floor, still well under 10°.
    const polar = Math.atan2(Math.hypot(dx, dz), up)
    expect(polar).toBeGreaterThan(0.08)
    expect(polar).toBeLessThan(0.18)
  })

  it('keeps the side the user was looking from, squared to the walls', () => {
    const f = topDownFraming(rooms, fromInside, { heightM: 2.8, fovDeg: fov, aspect })
    // From +z (a little +x): the camera stays on the +z side, straight on.
    expect(f.position[2]).toBeGreaterThan(f.target[2])
    expect(f.position[0]).toBeCloseTo(f.target[0])
  })

  it('has every room on screen, even when it starts zoomed into one room', () => {
    for (const asp of [375 / 700, 1.6]) {
      const f = topDownFraming(rooms, fromInside, { heightM: 2.8, fovDeg: fov, aspect: asp })
      const cam = new THREE.PerspectiveCamera(fov, asp, 0.1, 100)
      cam.position.set(...f.position)
      cam.lookAt(new THREE.Vector3(...f.target))
      cam.updateMatrixWorld()
      for (const r of rooms) for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, 2.8]) {
        const p = new THREE.Vector3(r.cx + sx * r.w / 2, y, r.cz + sz * r.d / 2).project(cam)
        expect(Math.abs(p.x)).toBeLessThan(1)
        expect(Math.abs(p.y)).toBeLessThan(1)
      }
    }
  })

  it('never stands further back than the zoom-out limit', () => {
    const f = topDownFraming(rooms, fromInside, { heightM: 2.8, fovDeg: fov, aspect, maxDistance: 5 })
    const d = Math.hypot(f.position[0] - f.target[0], f.position[1] - f.target[1], f.position[2] - f.target[2])
    expect(d).toBeLessThanOrEqual(5 + 1e-9)
  })
})
