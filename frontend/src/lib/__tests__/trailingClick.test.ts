/**
 * On a phone, the tap that dismisses a ring's backdrop is followed by a
 * `click` that the browser aims at whatever is under the finger NOW — the
 * backdrop is gone by then, so it lands on the wall and opens the ring
 * again ("one tap open, one tap close the same wall" did not close). A
 * mouse never does this: its click goes to the element pressed, which is
 * detached. The one click that trails a dismissal is swallowed.
 */
import { describe, expect, it } from 'vitest'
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
