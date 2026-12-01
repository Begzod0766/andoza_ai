import { describe, it, expect, vi, afterEach } from 'vitest'
import { tourScenePick } from '../tourScenePick'
import { onTourEvent } from '@/lib/studioTourEvents'

// Tour QA 2026-12-01: on "tap a wall or the floor" the hand points at the upper middle of the
// scene, where a ceiling light, a towel rail or a shower usually hangs. A tap there selected that
// thing (a fixture's card even opened over the tour) and the step never moved on.
describe('tourScenePick', () => {
  const offs: (() => void)[] = []
  afterEach(() => { offs.splice(0).forEach((off) => off()) })
  const picked = () => {
    const cb = vi.fn()
    offs.push(onTourEvent('surface-picked', cb))
    return cb
  }

  it('on the tap-a-wall step a pick does the step instead of selecting', () => {
    const heard = picked()
    const select = vi.fn()
    tourScenePick(select, () => true)({ kind: 'rail', id: 'r1' })
    expect(heard).toHaveBeenCalledTimes(1)
    expect(select).not.toHaveBeenCalled()
  })

  it('a deselect (null) on that step is passed through and does not count', () => {
    const heard = picked()
    const select = vi.fn()
    tourScenePick<string | null>(select, () => true)(null)
    expect(heard).not.toHaveBeenCalled()
    expect(select).toHaveBeenCalledWith(null)
  })

  it('off that step it is the plain select', () => {
    const heard = picked()
    const select = vi.fn()
    tourScenePick(select, () => false)('light-1')
    expect(heard).not.toHaveBeenCalled()
    expect(select).toHaveBeenCalledWith('light-1')
  })

  it('reads the step at the tap, not when it was wrapped', () => {
    const heard = picked()
    const select = vi.fn()
    let onStep = false
    const pick = tourScenePick(select, () => onStep)
    onStep = true
    pick('door-1')
    expect(heard).toHaveBeenCalledTimes(1)
    expect(select).not.toHaveBeenCalled()
  })
})
