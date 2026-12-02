/**
 * On a phone, the tap that dismisses a ring's backdrop is followed by a
 * `click` that the browser aims at whatever is under the finger NOW — the
 * backdrop is gone by then, so it lands on the wall and opens the ring
 * again ("one tap open, one tap close the same wall" did not close). A
 * mouse never does this: its click goes to the element pressed, which is
 * detached. The one click that trails a dismissal is swallowed.
 */
import { describe, expect, it, vi } from 'vitest'
import { createTrailingClickGuard, installTrailingClickGuard } from '@/lib/trailingClick'

describe('the click that trails a dismissal', () => {
  it('is swallowed once, within the window, and no more', () => {
    const g = createTrailingClickGuard()
    expect(g.shouldSwallow(1000)).toBe(false)
    g.arm(1000)
    expect(g.shouldSwallow(1200)).toBe(true)
    // Only the one.
    expect(g.shouldSwallow(1250)).toBe(false)
  })

  it('lets a later, deliberate tap through', () => {
    const g = createTrailingClickGuard()
    g.arm(1000)
    expect(g.shouldSwallow(1000 + 500)).toBe(false)
  })
})

/**
 * K2 (phone QA #440, 2026-12-02): after a tap on empty space closed a ring, the next tap on a wall
 * did not open its ring; only the one after did. The click trailing a dismissal always comes before
 * the next press, so once a new press starts nothing of the old tap is left to swallow — however
 * the ring was closed, and whether or not that click ever came.
 */
describe('a new press after a dismissal', () => {
  it('ends the window: the click that press makes goes through', () => {
    const g = createTrailingClickGuard()
    g.arm(1000)
    g.pressed()
    expect(g.shouldSwallow(1100)).toBe(false)
  })

  it('is heard on the page, in the capture phase', () => {
    const target = new EventTarget()
    const guard = installTrailingClickGuard(target, () => true)
    const click = () => {
      const e = new Event('click', { cancelable: true })
      target.dispatchEvent(e)
      return e.defaultPrevented
    }
    guard.arm(Date.now())
    expect(click()).toBe(true) // the trailing click
    guard.arm(Date.now())
    target.dispatchEvent(new Event('pointerdown'))
    expect(click()).toBe(false) // the next tap's own click
  })

  it('leaves a scripted click alone (tapThrough hands the tap on with one)', () => {
    const target = new EventTarget()
    const guard = installTrailingClickGuard(target, () => false)
    guard.arm(Date.now())
    const e = new Event('click', { cancelable: true })
    target.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(false)
  })
})

/**
 * K2, fast taps (phone QA #441, 2026-12-02): a tap within about a second of a ring closing on empty
 * space was lost, 5/5 — on the lock, the stage pill, the floor. iOS never sends the click of the tap
 * that closed the ring (its backdrop is gone by then: seen in the simulator's Safari), so the guard
 * stays armed until the next press, and iOS does not always deliver that press's pointerdown before
 * its click (#414: a tap soon after another can arrive as a bare click). The trailing click always
 * lands where the closing tap was; a click anywhere else is a new tap and must go through.
 */
describe('a fast tap elsewhere after a ring closed', () => {
  const CLOSED_AT = { x: 260, y: 500 } // the tap on empty space that closed the ring
  const LOCK = { x: 358, y: 100 } // the next tap, on the lock button

  function page() {
    const target = new EventTarget()
    const guard = installTrailingClickGuard(target, () => true)
    const send = (type: string, at: { x: number; y: number }) => {
      const e = new MouseEvent(type, { cancelable: true, clientX: at.x, clientY: at.y })
      target.dispatchEvent(e)
      return e.defaultPrevented
    }
    return { guard, send }
  }

  it.each([100, 200, 300, 400, 600, 900])('goes through %i ms later, as pointerdown → pointerup → click', (delay) => {
    vi.useFakeTimers({ now: 1_000_000 })
    const { guard, send } = page()
    guard.arm(Date.now(), CLOSED_AT)
    vi.advanceTimersByTime(delay)
    send('pointerdown', LOCK)
    vi.advanceTimersByTime(90)
    send('pointerup', LOCK)
    expect(send('click', LOCK)).toBe(false)
    vi.useRealTimers()
  })

  it.each([100, 200, 300, 390])('goes through %i ms later even when iOS sends only its click', (delay) => {
    vi.useFakeTimers({ now: 1_000_000 })
    const { guard, send } = page()
    guard.arm(Date.now(), CLOSED_AT)
    vi.advanceTimersByTime(delay)
    expect(send('click', LOCK)).toBe(false)
    vi.useRealTimers()
  })

  it('still swallows the trailing click itself, where the closing tap was', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    const { guard, send } = page()
    guard.arm(Date.now(), CLOSED_AT)
    vi.advanceTimersByTime(120)
    expect(send('click', { x: CLOSED_AT.x + 4, y: CLOSED_AT.y - 3 })).toBe(true)
    vi.useRealTimers()
  })

  it('swallows by time alone when the dismissal had no position (Escape)', () => {
    const g = createTrailingClickGuard()
    g.arm(1000)
    expect(g.shouldSwallow(1100, LOCK)).toBe(true)
  })
})
