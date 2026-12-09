/**
 * Owner's call (2026-12-09): a plain tap on a door or a window opens its own sheet, not the ring of
 * designs. The ring moved into the sheet's «Turi» row (`openRingFor`). Everything else a tap does is
 * unchanged — the nearest surface on the ray still owns the tap, so a wall with a door behind the hit
 * point still opens the wall's ring.
 */
import { describe, it, expect, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSurfaceRadialMenu } from './useSurfaceRadialMenu'

type Handler = (e: any) => void

function dispatch(handlers: Handler[]) {
  let stopped = false
  const e = { nativeEvent: { clientX: 120, clientY: 300 }, point: { x: 0, y: 1, z: -1.5 }, stopPropagation: () => { stopped = true } }
  for (const h of handlers) {
    h(e)
    if (stopped) break
  }
}

describe('a tap on a door or a window opens its sheet', () => {
  it('a door: the sheet, and no ring', () => {
    const onOpeningTap = vi.fn()
    const { result } = renderHook(() => useSurfaceRadialMenu({ current: null }, { onOpeningTap }))
    act(() => dispatch([result.current.holdBind('door', 'B', 'd1').onClick]))
    expect(onOpeningTap).toHaveBeenCalledWith({ wallId: 'B', elId: 'd1' })
    expect(result.current.radial).toBeNull()
  })

  it('a window: the sheet, and no ring', () => {
    const onOpeningTap = vi.fn()
    const { result } = renderHook(() => useSurfaceRadialMenu({ current: null }, { onOpeningTap }))
    act(() => dispatch([result.current.holdBind('window', 'C', 'w1').onClick]))
    expect(onOpeningTap).toHaveBeenCalledWith({ wallId: 'C', elId: 'w1' })
    expect(result.current.radial).toBeNull()
  })

  it('a wall with a door behind the hit point still opens the wall ring', () => {
    const onOpeningTap = vi.fn()
    const { result } = renderHook(() => useSurfaceRadialMenu({ current: null }, { onOpeningTap }))
    act(() => dispatch([result.current.holdBind('wall', 'A').onClick, result.current.holdBind('door', 'A', 'd1').onClick]))
    expect(onOpeningTap).not.toHaveBeenCalled()
    expect(result.current.radial?.surface).toBe('wall')
  })

  it('the floor and the ceiling are untouched', () => {
    const onOpeningTap = vi.fn()
    const { result } = renderHook(() => useSurfaceRadialMenu({ current: null }, { onOpeningTap }))
    act(() => dispatch([result.current.holdBind('floor').onClick]))
    expect(result.current.radial?.surface).toBe('floor')
    expect(onOpeningTap).not.toHaveBeenCalled()
  })

  it('without a sheet to open, a door tap still opens its ring', () => {
    const { result } = renderHook(() => useSurfaceRadialMenu({ current: null }))
    act(() => dispatch([result.current.holdBind('door', 'B', 'd1').onClick]))
    expect(result.current.radial?.surface).toBe('door')
  })
})

describe('«Turi» in the sheet opens the ring of designs for that opening', () => {
  it('opens the door ring on that door', () => {
    const { result } = renderHook(() => useSurfaceRadialMenu({ current: null }, { onOpeningTap: () => {} }))
    act(() => result.current.openRingFor('door', 'B', 'd1', { x: 187, y: 250 }))
    expect(result.current.radial).toMatchObject({ surface: 'door', wallId: 'B', elId: 'd1', x: 187, y: 250 })
  })

  it('closing it at once does not arm the door for dragging (it was not a double tap)', () => {
    const { result } = renderHook(() => useSurfaceRadialMenu({ current: null }, { onOpeningTap: () => {} }))
    act(() => result.current.openRingFor('window', 'C', 'w1', { x: 187, y: 250 }))
    let armed = true
    act(() => { armed = result.current.closeRadial() })
    expect(armed).toBe(false)
    expect(result.current.armedOpening).toBeNull()
  })
})
