/**
 * Phone QA 2026-12-21 (after #618): with a washing machine or a towel rail selected, a tap on the floor to
 * let it go also opened the FLOOR's ring; the next tap, on a wall, landed on that ring's backdrop and only
 * closed it (a tap there never goes on into the 3D, lib/tapThrough), so the wall's ring came on the
 * second tap. Reproduced in the local build (Playwright, 375 x 812, ?tapdebug=1): `ring-open floor` on the
 * deselecting tap, nothing on the first wall tap, `ring-open wall B` on the second.
 *
 * A tap away from a selected rail or machine now only lets it go, as a tap away from an open ring does.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSurfaceRadialMenu } from './useSurfaceRadialMenu'
import { useFixtureSelection } from '@/features/studio/fixtureSelection'

function tap(handler: (e: any) => void) {
  handler({ nativeEvent: { clientX: 190, clientY: 560 }, point: { x: 0, y: 0, z: 0 }, stopPropagation: () => {} })
}

describe('a tap away from a selected rail or machine (phone QA 2026-12-21)', () => {
  beforeEach(() => { useFixtureSelection.getState().select(null) })

  it('a floor tap lets the machine go and opens no ring; the next wall tap opens the wall ring', () => {
    const { result } = renderHook(() => useSurfaceRadialMenu({ current: null }))
    act(() => useFixtureSelection.getState().select({ kind: 'machine', id: 'w1' }))

    act(() => tap(result.current.holdBind('floor').onClick))
    expect(useFixtureSelection.getState().sel).toBeNull()
    expect(result.current.radial).toBeNull()

    act(() => tap(result.current.holdBind('wall', 'B').onClick))
    expect(result.current.radial?.surface).toBe('wall')
    expect(result.current.radial?.wallId).toBe('B')
  })

  it('the same for a towel rail and a tap on a wall', () => {
    const { result } = renderHook(() => useSurfaceRadialMenu({ current: null }))
    act(() => useFixtureSelection.getState().select({ kind: 'rail', id: 'r1' }))
    act(() => tap(result.current.holdBind('wall', 'A').onClick))
    expect(useFixtureSelection.getState().sel).toBeNull()
    expect(result.current.radial).toBeNull()
  })

  it('with nothing selected a floor tap still opens the floor ring', () => {
    const { result } = renderHook(() => useSurfaceRadialMenu({ current: null }))
    act(() => tap(result.current.holdBind('floor').onClick))
    expect(result.current.radial?.surface).toBe('floor')
  })
})
