import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useWallFocusStore } from '@/store/wallFocusStore'
import { cameraOutline, useCameraGoal } from '../useCameraGoal'
import type { RoomGeometry } from '@/store/roomStore'

// A 4 × 3 m room, vertices in mm.
const vertices = [[-2000, -1500], [2000, -1500], [2000, 1500], [-2000, 1500]] as [number, number][]
const wallIds = ['0', '1', '2', '3']
const room = { position: [0, 5, 8] as [number, number, number], target: [0, 1, 0] as [number, number, number] }
const flat = { position: [0, 12, 16] as [number, number, number], target: [3, 0, 0] as [number, number, number] }

type P = { framed: typeof room; framedKey: string; presetVersion: number; verts: [number, number][] }
const hook = (init: P) => renderHook((p: P) => useCameraGoal({
  framedCam: p.framed, framedKey: p.framedKey, presetVersion: p.presetVersion,
  vertices: p.verts, wallIds, height: 2.7, fovDeg: 68, aspect: 1,
}), { initialProps: init })

beforeEach(() => useWallFocusStore.setState({ hovered: null, turnTo: null, nonce: 0, view: 'overview' }))

it('frames a wizard rectangle before and after the API adds or refreshes its vertices', () => {
  const walls = ['A', 'B', 'C', 'D'].map((id, i) => ({ id, length: i % 2 ? 3000 : 5000, elements: [] }))
  const g = { walls } as RoomGeometry
  const outline = [[0, 0], [5000, 0], [5000, 3000], [0, 3000]]
  expect(cameraOutline(g)).toEqual(outline)
  expect(cameraOutline({ ...g, vertices })).toEqual(outline)
  expect(cameraOutline({ ...g, vertices, walls: walls.map((w, i) => ({ ...w, id: String(i) })) })).toEqual(vertices)
})

describe('useCameraGoal', () => {
  it('a chip press aims at the wall; a later recentre (preset bump) aims at the room again', () => {
    const { result, rerender } = hook({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    expect(result.current.target).toEqual(room.target)
    act(() => useWallFocusStore.getState().requestTurn('0'))
    rerender({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    expect(result.current.target).not.toEqual(room.target)
    const v = result.current.version
    rerender({ framed: room, framedKey: 'room', presetVersion: 1, verts: vertices })
    expect(result.current.target).toEqual(room.target)
    expect(result.current.version).toBeGreaterThan(v)
  })

  it('the flat toggle after a chip press frames the flat, not the old wall', () => {
    const { result, rerender } = hook({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    act(() => useWallFocusStore.getState().requestTurn('1'))
    rerender({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    rerender({ framed: flat, framedKey: 'flat', presetVersion: 0, verts: vertices })
    expect(result.current.target).toEqual(flat.target)
  })

  it('a geometry edit with the same numbers keeps the very same goal (no fly-back)', () => {
    const { result, rerender } = hook({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    act(() => useWallFocusStore.getState().requestTurn('0'))
    rerender({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    const before = result.current
    rerender({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices.map((p) => [...p] as [number, number]) })
    expect(result.current.position).toBe(before.position)
    expect(result.current.target).toBe(before.target)
  })

  it('pressing the same chip again bumps the version so the camera turns back', () => {
    const { result, rerender } = hook({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    act(() => useWallFocusStore.getState().requestTurn('0'))
    rerender({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    const v = result.current.version
    act(() => useWallFocusStore.getState().requestTurn('0'))
    rerender({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    expect(result.current.version).toBe(v + 1)
  })
})

// Tester item 6 (spec 2026-12-04, 6A): the camera list's ready views ride the same request as a
// wall chip, so a recentre or the flat toggle takes over from them the same way.
describe('useCameraGoal: the ready views', () => {
  it('«Old devor» faces the wall the opening view faces; «Chap» and «O\'ng» the walls beside it', () => {
    const { result, rerender } = hook({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    const goal = (v: 'front' | 'left' | 'right') => {
      act(() => useWallFocusStore.getState().requestView(v))
      rerender({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
      return result.current.target
    }
    // The room is seen from +z: the front wall is the far one (−z), left is −x, right is +x.
    expect(goal('front')[2]).toBeLessThan(0)
    expect(goal('left')[0]).toBeLessThan(0)
    expect(goal('right')[0]).toBeGreaterThan(0)
  })

  it('«Yuqoridan» looks down on the room from above; a recentre gives the opening view back', () => {
    const { result, rerender } = hook({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    act(() => useWallFocusStore.getState().requestView('top'))
    rerender({ framed: room, framedKey: 'room', presetVersion: 0, verts: vertices })
    const { position, target } = result.current
    expect(position[1] - target[1]).toBeGreaterThan(5 * Math.hypot(position[0] - target[0], position[2] - target[2]))
    rerender({ framed: room, framedKey: 'room', presetVersion: 1, verts: vertices })
    expect(result.current.target).toEqual(room.target)
  })

  it('remembers which view was picked, and a room switch (reset) goes back to «Umumiy»', () => {
    act(() => useWallFocusStore.getState().requestView('left'))
    expect(useWallFocusStore.getState().view).toBe('left')
    act(() => useWallFocusStore.getState().setView(null))
    expect(useWallFocusStore.getState().view).toBeNull()
    act(() => useWallFocusStore.getState().reset())
    expect(useWallFocusStore.getState().view).toBe('overview')
  })
})
