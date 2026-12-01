/**
 * #173: on iOS the first drag right after closing the ring (~0.1 s) did nothing; 0.4 s later it
 * worked. A `dblclick` listener makes WebKit wait ~350 ms after a tap for a second one, and a touch
 * starting in that window is read as that second tap, not as a drag. DoubleClickFocus finds a
 * double tap from pointer events instead, so the scene has no `dblclick` listener.
 */
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import * as THREE from 'three'

const el = document.createElement('canvas')
vi.mock('@react-three/fiber', () => ({
  useThree: () => ({ gl: { domElement: el }, camera: new THREE.PerspectiveCamera(), scene: new THREE.Scene() }),
  useFrame: () => {},
}))
import { DoubleClickFocus } from '../CameraControls'
import { claimItemPress } from '../pressDrag'

const tap = (x: number, y: number, t: number) => {
  vi.setSystemTime(t)
  el.dispatchEvent(new MouseEvent('pointerdown', { clientX: x, clientY: y, bubbles: true }))
  el.dispatchEvent(new MouseEvent('pointerup', { clientX: x, clientY: y, bubbles: true }))
}

describe('DoubleClickFocus without a dblclick listener (#173)', () => {
  it('adds no dblclick listener to the canvas', () => {
    const spy = vi.spyOn(el, 'addEventListener')
    render(<DoubleClickFocus controlsRef={{ current: null }} onEmpty={() => {}} />)
    expect(spy.mock.calls.map(([type]) => type)).not.toContain('dblclick')
  })

  it('two quick taps in one place on empty space recentre; slow, far or dragged ones do not', () => {
    vi.useFakeTimers()
    const onEmpty = vi.fn()
    render(<DoubleClickFocus controlsRef={{ current: null }} onEmpty={onEmpty} />)
    tap(100, 100, 1000); tap(102, 101, 1200)
    expect(onEmpty).toHaveBeenCalledTimes(1)
    tap(100, 100, 5000); tap(100, 100, 5600) // too slow
    tap(100, 100, 9000); tap(160, 100, 9100) // too far apart
    expect(onEmpty).toHaveBeenCalledTimes(1)
    // A drag is not a tap.
    vi.setSystemTime(12000)
    el.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, clientY: 100 }))
    el.dispatchEvent(new MouseEvent('pointerup', { clientX: 180, clientY: 100 }))
    tap(180, 100, 12100)
    expect(onEmpty).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  // Safari QA #420 (2026-12-01): a pipe, then another pipe ~0.15 s later and ~20 px away, read as a double
  // tap, and the camera swung to focus on the second: the next tap fell on a wall. A press an item took (a
  // pipe, a point, a rail, the riser: claimItemPress) is that item's tap, not half of a double tap.
  it('two quick taps that items took (pipe, then pipe) do not move the camera', () => {
    vi.useFakeTimers()
    document.body.appendChild(el)
    const onEmpty = vi.fn()
    render(<DoubleClickFocus controlsRef={{ current: null }} onEmpty={onEmpty} />)
    const itemTap = (x: number, y: number, t: number) => {
      vi.setSystemTime(t)
      el.dispatchEvent(new MouseEvent('pointerdown', { clientX: x, clientY: y, bubbles: true }))
      claimItemPress() // what the pipe's tube does on its pointerdown
      el.dispatchEvent(new MouseEvent('pointerup', { clientX: x, clientY: y, bubbles: true }))
    }
    for (const gap of [0, 50, 100, 154, 200, 273, 340]) {
      itemTap(258, 268, 20000 + gap * 10)
      itemTap(239, 258, 20000 + gap * 11)
    }
    // A pipe, then the floor right beside it: still not a double tap on the floor.
    itemTap(100, 100, 40000); tap(102, 101, 40150)
    expect(onEmpty).not.toHaveBeenCalled()
    // Two taps on empty space still recentre.
    tap(100, 100, 50000); tap(102, 101, 50200)
    expect(onEmpty).toHaveBeenCalledTimes(1)
    el.remove()
    vi.useRealTimers()
  })
})
