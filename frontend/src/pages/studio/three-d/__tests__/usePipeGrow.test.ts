import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement, StrictMode } from 'react'
import { renderHook, act } from '@testing-library/react'
import { useRoomStore } from '@/store/roomStore'
import {
  newPointIds, growProgress, regrowPoints, runLengths, writeCut, resetPipeGrowSession, usePipeGrow,
  POINT_GROW_MS, WHOLE_GROW_MS, REGROW_MS,
} from '../usePipeGrow'

type P = [number, number, number]
const L: P[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0]]   // an L, 2 m long

describe('pure helpers', () => {
  it('newPointIds lists the ids not seen before', () => {
    expect(newPointIds(['a'], ['a', 'b'])).toEqual(['b'])
    expect(newPointIds(['a', 'b'], ['a'])).toEqual([])
  })
  it('growProgress is ease-out cubic, clamped', () => {
    expect(growProgress(350, 700)).toBeCloseTo(0.875, 5)
    expect(growProgress(800, 700)).toBe(1)
    expect(growProgress(-5, 700)).toBe(0)
    expect(growProgress(10, 0)).toBe(1)
  })
})

describe('writeCut', () => {
  /** A run's segment buffer as LineGeometry lays it out: 6 floats a segment (start xyz, end xyz). */
  const buf = (r: P[]) => new Float32Array((r.length - 1) * 6)
  const seg = (a: Float32Array, k: number) => Array.from(a.slice(k * 6, k * 6 + 6))

  it('writes the cut into the same full-length array and says how many segments to draw', () => {
    const out = [buf(L)]
    const array = out[0]
    const lens = runLengths([L])
    expect(writeCut([L], lens, 0.25, out)).toEqual([1])
    expect(seg(array, 0)).toEqual([0, 0, 0, 0.5, 0, 0])
    expect(writeCut([L], lens, 0.75, out)).toEqual([2])   // past the corner
    expect(seg(array, 0)).toEqual([0, 0, 0, 1, 0, 0])
    expect(seg(array, 1)).toEqual([1, 0, 0, 1, 0.5, 0])
    expect(writeCut([L], lens, 1, out)).toEqual([2])
    expect(seg(array, 1)).toEqual([1, 0, 0, 1, 1, 0])
    expect(out[0]).toBe(array)   // no new array
    expect(array).toHaveLength(12)
    expect(writeCut([L], lens, 0, out)).toEqual([0])
  })

  it('measures t over all runs together: a run the cut has not reached draws nothing', () => {
    const runs: P[][] = [[[0, 0, 0], [1, 0, 0]], [[5, 0, 0], [7, 0, 0]]]   // 1 m then 2 m
    const out = runs.map(buf)
    const lens = runLengths(runs)
    expect(lens).toEqual([[1], [2]])
    expect(writeCut(runs, lens, 1 / 3, out)).toEqual([1, 0])
    expect(writeCut(runs, lens, 0.5, out)).toEqual([1, 1])
    expect(seg(out[1], 0)).toEqual([5, 0, 0, 5.5, 0, 0])
  })
})

describe('usePipeGrow', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] })
    resetPipeGrowSession()
    useRoomStore.setState({ isDirty: true })   // an edit; a load leaves it false
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const settle = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
  const base = { enabled: true, suppress: false, roomKey: 'r1' }
  /** Mounts with `ids` (and burns the one whole-scheme run), so what follows is per-point growth. */
  const mounted = (ids: string[], over: Partial<typeof base> = {}) => {
    const hook = renderHook((p: { ids: string[] } & typeof base) => usePipeGrow({ pointIds: p.ids, enabled: p.enabled, suppress: p.suppress, roomKey: p.roomKey }),
      { initialProps: { ids, ...base, ...over } })
    settle(WHOLE_GROW_MS + 100)
    return hook
  }

  it('a new id grows to done in 700 ms', () => {
    const { result, rerender } = mounted(['a'])
    expect(result.current.growing.size).toBe(0)
    rerender({ ids: ['a', 'b'], ...base })
    expect(result.current.growing.get('b')).toBe(0)
    settle(350)
    const mid = result.current.growing.get('b')!
    expect(mid).toBeGreaterThan(0.5); expect(mid).toBeLessThan(1)
    settle(POINT_GROW_MS)
    expect(result.current.growing.size).toBe(0)
    expect(result.current.active).toBe(false)
  })

  it('suppress: no entry appears', () => {
    const { result, rerender } = mounted(['a'])
    rerender({ ids: ['a', 'b'], ...base, suppress: true })
    expect(result.current.growing.size).toBe(0)
  })

  it('a drag starting mid-growth ends it', () => {
    const { result, rerender } = mounted(['a'])
    rerender({ ids: ['a', 'b'], ...base })
    settle(100)
    rerender({ ids: ['a', 'b'], ...base, suppress: true })
    expect(result.current.growing.size).toBe(0)
  })

  it('reduced motion: nothing grows, not even the whole scheme', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} }))
    const { result, rerender } = renderHook((p: { ids: string[] }) => usePipeGrow({ pointIds: p.ids, ...base }), { initialProps: { ids: ['a'] } })
    expect(result.current.wholeScheme).toBeNull()
    rerender({ ids: ['a', 'b'] })
    expect(result.current.growing.size).toBe(0)
  })

  it('the whole scheme runs once per session, 1200 ms', () => {
    const first = renderHook(() => usePipeGrow({ pointIds: ['a'], ...base }))
    expect(first.result.current.wholeScheme).toBe(0)
    settle(600)
    expect(first.result.current.wholeScheme).toBeGreaterThan(0)
    settle(WHOLE_GROW_MS)
    expect(first.result.current.wholeScheme).toBeNull()
    const second = renderHook(() => usePipeGrow({ pointIds: ['a'], ...base }))
    expect(second.result.current.wholeScheme).toBeNull()
  })

  it('a room load (key change, or the store not dirty) does not grow its points', () => {
    const { result, rerender } = mounted(['a'])
    rerender({ ids: ['x', 'y', 'z'], ...base, roomKey: 'r2' })
    expect(result.current.growing.size).toBe(0)
    const again = mounted([])
    useRoomStore.setState({ isDirty: false })
    again.rerender({ ids: ['p', 'q'], ...base })
    expect(again.result.current.growing.size).toBe(0)
  })

  it('a design applied (empty to several points, store dirty) grows them together', () => {
    mounted(['burn']).unmount()   // the session's one whole-scheme reveal is spent
    const { result, rerender } = mounted([])
    rerender({ ids: ['a', 'b'], ...base })
    expect([...result.current.growing.keys()].sort()).toEqual(['a', 'b'])
  })

  it('a second point added while one grows grows too, and re-renders for it', () => {
    let renders = 0
    const hook = renderHook((p: { ids: string[] }) => { renders++; return usePipeGrow({ pointIds: p.ids, ...base }) }, { initialProps: { ids: ['a'] } })
    settle(WHOLE_GROW_MS + 100)
    hook.rerender({ ids: ['a', 'b'] })
    settle(200)
    const before = renders
    hook.rerender({ ids: ['a', 'b', 'c'] })
    const afterRerender = renders
    expect(hook.result.current.growing.has('c')).toBe(true)
    expect(afterRerender - before).toBeGreaterThanOrEqual(2)   // the rerender and the state bump of the start
    settle(POINT_GROW_MS + 50)
    expect(hook.result.current.growing.size).toBe(0)
    expect(hook.result.current.active).toBe(false)
  })

  it('survives StrictMode (mount, unmount, remount): the whole scheme still finishes', () => {
    const hook = renderHook(() => usePipeGrow({ pointIds: ['a'], ...base }), { wrapper: ({ children }) => createElement(StrictMode, null, children) })
    settle(WHOLE_GROW_MS + 100)
    expect(hook.result.current.wholeScheme).toBeNull()
    expect(hook.result.current.active).toBe(false)
  })

  it('undo and redo do not replay', () => {
    const { result, rerender } = mounted(['a', 'b'])
    // An undo through the store's own history: the point comes back with no growing.
    act(() => { useRoomStore.temporal.getState().undo() })
    rerender({ ids: ['a'], ...base })
    act(() => { useRoomStore.temporal.getState().redo() })
    rerender({ ids: ['a', 'b'], ...base })
    expect(result.current.growing.size).toBe(0)
  })

  /** Gives the store one undo step: undoing it brings back a room with no points. */
  const oneUndoStep = () => useRoomStore.temporal.setState({ pastStates: [{ ...useRoomStore.temporal.getState().pastStates[0], plumbing: [] } as never], futureStates: [] })

  it('an undo whose commit lands late (a slow WebView) still does not replay', () => {
    const { result, rerender } = mounted(['a'])
    oneUndoStep()
    act(() => { useRoomStore.temporal.getState().undo() })
    settle(1000)
    rerender({ ids: ['a', 'b'], ...base })
    expect(result.current.growing.size).toBe(0)
  })

  it('the history-jump flag is one-shot: a point added after the undo was seen grows', () => {
    const { result, rerender } = mounted(['a', 'b'])
    act(() => { useRoomStore.temporal.getState().undo() })
    rerender({ ids: ['a'], ...base })
    rerender({ ids: ['a', 'c'], ...base })
    expect(result.current.growing.has('c')).toBe(true)
  })

  it('an undo that leaves the points alone does not swallow the next added point', () => {
    const { result, rerender } = mounted(['a'])
    act(() => { useRoomStore.temporal.getState().undo() })   // e.g. a wall colour: the points do not change
    act(() => { useRoomStore.getState().addPlumbing({ id: 'b', kind: 'cold', wallId: 'A', positionMm: 500, heightMm: 600 }) })
    rerender({ ids: ['a', 'b'], ...base })
    expect(result.current.growing.has('b')).toBe(true)
  })

  it('regrowPoints grows the given ids for 500 ms', () => {
    const { result } = mounted(['a', 'b'])
    act(() => regrowPoints(['b']))
    expect(result.current.growing.get('b')).toBe(0)
    settle(REGROW_MS + 50)
    expect(result.current.growing.size).toBe(0)
  })
})
