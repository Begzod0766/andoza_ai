/**
 * K2, fast taps (phone QA #441, 2026-12-02): a tap within about a second of a ring closing on empty
 * space was lost, 5/5 — on the lock, the stage pill, the floor.
 *
 * The real pieces: the hook's open and dismiss, the ring's backdrop and the page's trailing-click
 * guard. The ring closes on a tap at one spot; iOS never sends that tap's click (the backdrop is gone
 * by then). The next tap, elsewhere and 100–900 ms later, must not be taken for it — whether its
 * pointerdown arrives first or, as iOS sometimes does after a recent tap, not at all.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import SurfaceRadialMenu from '@/components/studio/SurfaceRadialMenu'
import { pageTrailingClick } from '@/lib/trailingClick'
import { useSurfaceRadialMenu } from './useSurfaceRadialMenu'

function pointer(type: string, id: number, x: number, y: number, buttons = 1) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, clientX: x, clientY: y })
  Object.assign(e, { pointerId: id, pointerType: 'touch', isPrimary: true })
  return e
}

afterEach(() => { cleanup(); vi.useRealTimers() })

const EMPTY = { x: 260, y: 500 } // where the ring is closed
const LOCK = { x: 358, y: 100 } // the lock button, tapped next

function openThenCloseOnEmptySpace() {
  vi.useFakeTimers({ now: 1_000_000 })
  const ref = { current: null }
  const { result } = renderHook(() => useSurfaceRadialMenu(ref))
  act(() => { result.current.holdBind('floor').onClick({ clientX: 200, clientY: 440 }) })
  const r = result.current.radial!
  const view = render(<SurfaceRadialMenu x={r.x} y={r.y} surface={r.surface} items={[]} onClose={result.current.closeRadial} onDismiss={result.current.dismissRadial} />)
  const backdrop = view.container.firstElementChild as HTMLElement
  act(() => {
    backdrop.dispatchEvent(pointer('pointerdown', 2, EMPTY.x, EMPTY.y))
    backdrop.dispatchEvent(pointer('pointerup', 2, EMPTY.x, EMPTY.y, 0))
  })
  view.unmount()
  expect(result.current.radial).toBeNull()
}

describe('a fast tap after a ring closed on empty space (#441 K2)', () => {
  it.each([100, 200, 300, 400, 600, 900])('the lock tapped %i ms later is not swallowed (pointerdown → pointerup → click)', (delay) => {
    openThenCloseOnEmptySpace()
    act(() => { vi.advanceTimersByTime(delay) })
    window.dispatchEvent(pointer('pointerdown', 3, LOCK.x, LOCK.y))
    act(() => { vi.advanceTimersByTime(80) })
    window.dispatchEvent(pointer('pointerup', 3, LOCK.x, LOCK.y, 0))
    expect(pageTrailingClick().shouldSwallow(Date.now(), LOCK)).toBe(false)
  })

  it.each([100, 200, 300, 390])('the lock tapped %i ms later is not swallowed when only its click arrives', (delay) => {
    openThenCloseOnEmptySpace()
    act(() => { vi.advanceTimersByTime(delay) })
    expect(pageTrailingClick().shouldSwallow(Date.now(), LOCK)).toBe(false)
  })

  it('the closing tap\'s own click, if it comes, is still swallowed where it was', () => {
    openThenCloseOnEmptySpace()
    act(() => { vi.advanceTimersByTime(60) })
    expect(pageTrailingClick().shouldSwallow(Date.now(), EMPTY)).toBe(true)
  })
})
