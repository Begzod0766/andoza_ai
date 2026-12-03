import { describe, it, expect } from 'vitest'
import { handlePoints, pickMoveTarget, type MoveTarget, type WallHandle } from '../RoomSlide'

// The QA room: 2.5 m along x, 2.0 m deep, moving along x.
const room: MoveTarget = { id: 'r', cx: 0, cz: 0, w: 2.5, d: 2.0 }
const handles: WallHandle[] = handlePoints(room).map((h) => ({
  key: h.side, x: h.x, z: h.z, axis: h.side === 'B' || h.side === 'D' ? 'x' : 'z',
}))
const at = (x: number, z: number) => ({ x, z })

describe('pickMoveTarget', () => {
  it('a press just past the arrow tip moves the room, not the wall behind it', () => {
    // Tip at 0.5 m; wall B handle at 0.95 m grabs from 0.6 m.
    expect(pickMoveTarget(at(0.7, 0), room, 'x', handles)).toEqual({ kind: 'arrow' })
    expect(pickMoveTarget(at(-0.7, 0), room, 'x', handles)).toEqual({ kind: 'arrow' })
  })

  it('a press on the handle itself resizes', () => {
    expect(pickMoveTarget(at(0.95, 0), room, 'x', handles)).toEqual({ kind: 'handle', key: 'B', axis: 'x' })
    expect(pickMoveTarget(at(0, 0.7), room, 'x', handles)).toEqual({ kind: 'handle', key: 'C', axis: 'z' })
  })

  it('a press in the arrow middle moves the room', () => {
    expect(pickMoveTarget(at(0.1, 0.2), room, 'x', handles)).toEqual({ kind: 'arrow' })
  })

  it('a press elsewhere is neither', () => {
    expect(pickMoveTarget(at(0.5, 0.5), room, 'x', handles)).toBeNull()
  })

  it('on a tiny room the handle can still be grabbed', () => {
    const tiny: MoveTarget = { id: 't', cx: 0, cz: 0, w: 1.6, d: 2.0 }
    const th: WallHandle[] = handlePoints(tiny).map((h) => ({
      key: h.side, x: h.x, z: h.z, axis: h.side === 'B' || h.side === 'D' ? 'x' : 'z',
    }))
    expect(pickMoveTarget(at(0.5, 0), tiny, 'x', th)).toEqual({ kind: 'handle', key: 'B', axis: 'x' })
  })

  it('without an axis only handles answer', () => {
    expect(pickMoveTarget(at(0.7, 0), room, null, handles)).toEqual({ kind: 'handle', key: 'B', axis: 'x' })
  })
})
