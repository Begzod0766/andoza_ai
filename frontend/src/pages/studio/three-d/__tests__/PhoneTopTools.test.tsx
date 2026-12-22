/** The phone's top-row tools (spec 2026-12-01): the camera, the AI designer and the lock. */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within, renderHook, act } from '@testing-library/react'
import i18n from '@/i18n'
import { PhoneTopTools, TOOLS_WITH_RESET_PX, useResetFitsHeader, type PhoneTopToolsProps } from '../PhoneTopTools'

function props(over: Partial<PhoneTopToolsProps> = {}): PhoneTopToolsProps {
  return {
    listOpen: false, onToggleList: vi.fn(), onPick: vi.fn(),
    panorama: false, cameraStation: null,
    viewLocked: false, onToggleLock: vi.fn(), onOpenAi: vi.fn(),
    view: 'overview', onView: vi.fn(), showViews: true, onSnapshot: vi.fn(), onRender: vi.fn(), onResetView: vi.fn(),
    ...over,
  }
}

describe('PhoneTopTools', () => {
  it('order: camera, AI, lock — the camera and the lock marked for the tour', () => {
    render(<PhoneTopTools {...props()} />)
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual([
      i18n.t('studio.three_d.kameralar'),
      i18n.t('ai.builder_title'),
      i18n.t('studio.three_d.tahrirlashni_qulflash'),
    ])
    expect(document.querySelector('[data-tour="camera"]')).not.toBeNull()
    expect(document.querySelector('[data-tour="lock"]')).not.toBeNull()
  })

  it('list_drops_down: the camera list opens BELOW the button, and a pick stands at that camera', () => {
    const p = props({ listOpen: true })
    render(<PhoneTopTools {...p} />)
    const list = screen.getByTestId('camera-list')
    // Across the screen under the header: anchored to the button it ran off the right edge.
    expect(list).toHaveClass('overflow-y-auto', 'overscroll-contain')
    expect(list).toHaveClass('top-[5.5rem]')
    expect(list.className).toContain('max-h-[calc(100dvh-6rem-')
    expect(list.className).toMatch(/\bfixed\b/)
    expect(list.className).toMatch(/\binset-x-3\b/)
    expect(list.className).not.toMatch(/\bbottom-full\b/)
    expect(within(list).getAllByRole('button')).toHaveLength(13)
    const header = within(list).getByRole('button', { name: 'Yopish' }).parentElement!
    fireEvent.touchStart(header, { touches: [{clientX:20,clientY:100}] })
    fireEvent.touchEnd(header, { touches: [], changedTouches: [{clientX:100,clientY:111}] })
    expect(p.onToggleList).not.toHaveBeenCalled()
    fireEvent.touchStart(header, { touches: [{clientX:20,clientY:100}] })
    fireEvent.touchEnd(header, { touches: [], changedTouches: [{clientX:20,clientY:170}] })
    expect(p.onToggleList).toHaveBeenCalledTimes(1)
    fireEvent.click(within(list).getByTestId('camera-list-render'))
    expect(p.onRender).toHaveBeenCalledTimes(1)
    fireEvent.click(within(list).getByRole('button', { name: /Atrofga qarash/ }))
    expect(p.onPick).toHaveBeenCalledWith(null)
    fireEvent.click(within(list).getByRole('button', { name: 'Old devor' }))
    expect(p.onView).toHaveBeenCalledWith('front')
  })

  it('touch_targets: every button is at least 44 px', () => {
    render(<PhoneTopTools {...props()} />)
    for (const b of screen.getAllByRole('button')) expect(b.className).toMatch(/\bh-11\b/)
  })

  it('wires the lock and the AI designer', () => {
    const p = props({ viewLocked: true })
    const { rerender } = render(<PhoneTopTools {...p} />)
    expect(screen.queryByRole('button', { name: i18n.t('ai.builder_title') })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio.three_d.tahrirlashni_yoqish') }))
    expect(p.onToggleLock).toHaveBeenCalled()
    rerender(<PhoneTopTools {...p} viewLocked={false} />)
    fireEvent.click(screen.getByRole('button', { name: i18n.t('ai.builder_title') }))
    expect(p.onOpenAi).toHaveBeenCalled()
  })
})

// Tester item 6, in the header row since the owner's brief 2026-12-18 (it stood alone under ‹).
describe('the reset-view button (⟲) in the header row', () => {
  const reset = () => screen.queryByRole('button', { name: "Boshlang'ich ko'rinish" })

  it('is not there while the opening view is on screen', () => {
    render(<PhoneTopTools {...props({ view: 'overview' })} />)
    expect(reset()).toBeNull()
  })

  it.each([['a ready view', 'front'], ['a camera the user moved', null]] as const)(
    'shows after %s, first in the row, and brings the opening view back', (_n, view) => {
      const onResetView = vi.fn()
      render(<PhoneTopTools {...props({ view, onResetView })} />)
      expect(screen.getAllByRole('button')[0]).toBe(reset())
      expect(reset()).toHaveAttribute('title', "Boshlang'ich ko'rinish")
      fireEvent.click(reset()!)
      expect(onResetView).toHaveBeenCalledTimes(1)
    })

  it('not at a picture camera or the 360 one (the list leads out of those)', () => {
    const { rerender } = render(<PhoneTopTools {...props({ view: null, cameraStation: 2 })} />)
    expect(reset()).toBeNull()
    rerender(<PhoneTopTools {...props({ view: null, panorama: true })} />)
    expect(reset()).toBeNull()
  })

  it('is round and 44 px in the header style, like its neighbours', () => {
    render(<PhoneTopTools {...props({ view: null })} />)
    const cls = reset()!.className
    expect(cls).toMatch(/\bh-11\b/)
    expect(cls).toMatch(/\bw-11\b/)
    expect(cls).toMatch(/\brounded-full\b/)
    expect(cls.trim()).toBe(screen.getByRole('button', { name: i18n.t('ai.builder_title') }).className.trim())
  })
})

// A phone browser's header (‹ … ? ⋮) leaves the slot ~179 px at 375 px: four buttons need 200.
describe('⟲ when the header slot is too narrow', () => {
  it('resetInMenu: not in the row (it is a ⋮ row then)', () => {
    render(<PhoneTopTools {...props({ view: null, resetInMenu: true })} />)
    expect(screen.queryByRole('button', { name: "Boshlang'ich ko'rinish" })).toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(3)
  })

  it('useResetFitsHeader reads the slot width and follows its changes', () => {
    let cb: () => void = () => {}
    const disconnect = vi.fn()
    const RO = vi.fn(function (this: unknown, f: () => void) { cb = f; return { observe: vi.fn(), disconnect } })
    vi.stubGlobal('ResizeObserver', RO)
    const slot = document.createElement('div')
    let width = 179
    Object.defineProperty(slot, 'clientWidth', { get: () => width })
    const { result, unmount } = renderHook(() => useResetFitsHeader(slot))
    expect(TOOLS_WITH_RESET_PX).toBe(200)
    expect(result.current).toBe(false)
    width = 223 // the app's WebView: no ‹
    act(() => cb())
    expect(result.current).toBe(true)
    unmount()
    expect(disconnect).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('no slot (the tools float over the view): it fits', () => {
    const { result } = renderHook(() => useResetFitsHeader(null))
    expect(result.current).toBe(true)
  })
})
