/**
 * The camera keeps the user's view through a canvas that only changes height (phone QA 2026-11-29: the
 * keyboard of the AI prompt shrank the canvas and gave it back, and the camera went home). The framing
 * follows the canvas's shape only when a re-frame is asked for: a width change, a room change, «home».
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { useCanvasFraming } from '../useCanvasFraming'

let observed: ((entries: Array<{ contentRect: { width: number; height: number } }>) => void) | null = null
class RO { constructor(cb: typeof observed) { observed = cb } observe() {} disconnect() {} }

beforeEach(() => { vi.stubGlobal('ResizeObserver', RO) })
afterEach(() => { vi.unstubAllGlobals(); observed = null })

function useHarness() {
  const [presetVersion, setPresetVersion] = useState(0)
  const f = useCanvasFraming({ preset: 'corner', W: 2.5, D: 2, H: 2.7, roomId: 'r1', setPresetVersion, presetVersion })
  return { ...f, presetVersion, setPresetVersion }
}


const size = (width: number, height: number) => act(() => observed!([{ contentRect: { width, height } }]))

describe('useCanvasFraming on a phone', () => {
  it('starts with the full phone viewport and uses the same frame again on reset', () => {
    vi.stubGlobal('innerWidth', 375)
    vi.stubGlobal('innerHeight', 812)
    const r = renderHook(() => {
      const h = useHarness()
      if (!h.canvasBoxRef.current) h.canvasBoxRef.current = document.createElement('div')
      return h
    })
    const first = r.result.current.initCam
    size(375, 812)
    expect(r.result.current.cam).toEqual(first)
    size(812, 375)
    expect(r.result.current.cam).not.toEqual(first)
    expect(r.result.current.initCam).toBe(first)
    size(375, 812)
    act(() => r.result.current.setPresetVersion((n) => n + 1))
    expect(r.result.current.cam).toEqual(first)
  })

  it('a height-only change (the keyboard) does not move the framing', () => {
    // The ref is read in a mount effect: hand it a node before the first render's effects.
    const r = renderHook(() => {
      const h = useHarness()
      if (!h.canvasBoxRef.current) h.canvasBoxRef.current = document.createElement('div')
      return h
    })
    size(400, 760)                       // first measure of a narrow canvas: framed for it
    const framed = r.result.current.cam
    const version = r.result.current.presetVersion
    size(400, 420)                       // the keyboard is up: a new framing here sends the camera home
    expect(r.result.current.cam).toEqual(framed)
    size(400, 760)                       // and down again
    expect(r.result.current.cam).toEqual(framed)
    expect(r.result.current.presetVersion).toBe(version)
  })

  it('a re-frame asked for (home) takes the canvas as it is now', () => {
    const r = renderHook(() => {
      const h = useHarness()
      if (!h.canvasBoxRef.current) h.canvasBoxRef.current = document.createElement('div')
      return h
    })
    size(400, 760)
    const tall = r.result.current.cam
    size(400, 420)
    act(() => r.result.current.setPresetVersion((n) => n + 1))
    expect(r.result.current.cam).not.toEqual(tall)
  })
})
