/** The hidden `?tapdebug=1` tap log (phone QA #414 3a): off and silent unless asked for. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { clearTapLog, describeTarget, resetTapDebugForTests, tapDebugOn, tapLog, tapLogText, tapNote, TAP_LOG_MAX } from '@/lib/tapDebug'
import { TapDebugPanel } from '@/components/studio/TapDebugPanel'
import { usePipeSelection, type PipeSel } from '@/features/studio/pipeSelection'

const at = (search: string) => window.history.replaceState(null, '', `/studio/r1/ichkarida${search}`)

beforeEach(() => { resetTapDebugForTests(); window.sessionStorage.clear(); at('') })
afterEach(() => { vi.restoreAllMocks(); resetTapDebugForTests(); window.sessionStorage.clear(); at(''); usePipeSelection.getState().select(null) })

describe('tapDebug off (no flag)', () => {
  it('is off, notes nothing, listens to nothing, and the panel renders nothing', () => {
    const add = vi.spyOn(window, 'addEventListener')
    expect(tapDebugOn()).toBe(false)
    tapNote('pipe-tap', 'x')
    expect(tapLog()).toHaveLength(0)
    expect(add).not.toHaveBeenCalled()
    const { container } = render(<TapDebugPanel />)
    expect(container.innerHTML).toBe('')
  })

  it('?tapdebug=0 turns a tab that had it off again', () => {
    window.sessionStorage.setItem('andoza.tapdebug', '1')
    at('?tapdebug=0')
    expect(tapDebugOn()).toBe(false)
    expect(window.sessionStorage.getItem('andoza.tapdebug')).toBeNull()
  })
})

describe('tapDebug on (?tapdebug=1)', () => {
  beforeEach(() => at('?tapdebug=1'))

  it('notes pointer events with the element, never its text, and keeps the flag for the tab', () => {
    expect(tapDebugOn()).toBe(true)
    expect(window.sessionStorage.getItem('andoza.tapdebug')).toBe('1')
    const b = document.createElement('button')
    b.setAttribute('aria-label', 'Yopish')
    b.textContent = 'Ali Valiyev +998 90 123 45 67'
    document.body.appendChild(b)
    b.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10.4, clientY: 20.6 }))
    const text = tapLogText()
    expect(text).toMatch(/click button "Yopish" @10,21/)
    expect(text).not.toMatch(/Ali|998/)
    b.remove()
  })

  it('keeps the last lines only, in sessionStorage too', () => {
    tapDebugOn()
    for (let i = 0; i < TAP_LOG_MAX + 10; i++) tapNote('n', String(i))
    expect(tapLog()).toHaveLength(TAP_LOG_MAX)
    expect(JSON.parse(window.sessionStorage.getItem('andoza.tapdebug.log')!)).toHaveLength(TAP_LOG_MAX)
    clearTapLog()
    expect(tapLog()).toHaveLength(0)
  })

  it('survives a storage that refuses (Safari private mode)', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceeded') })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    expect(() => tapDebugOn()).not.toThrow()
    expect(() => tapNote('pipe-tap', 'x')).not.toThrow()
    expect(tapLog().at(-1)?.kind).toBe('pipe-tap')
  })

  it('the panel shows the newest line first, with the card\'s state', () => {
    tapDebugOn()
    render(<TapDebugPanel />)
    const sel = { kind: 'cold', group: 'water', at: { wallId: 'A', positionMm: 1 }, world: [0, 0, 0], key: 'trunk-cold-20-1' } as PipeSel
    act(() => { usePipeSelection.getState().select(sel) })
    act(() => { tapNote('pipe-tap', '80 ms') })
    const shown = screen.getByText(/pipe-tap 80 ms/).textContent!
    expect(shown.indexOf('pipe-tap')).toBeLessThan(shown.indexOf('card open cold trunk-cold-20-1'))
    expect(screen.getByRole('button', { name: /Nusxa/ })).toBeInTheDocument()
  })
})

describe('describeTarget', () => {
  it('names the canvas, the pipe card and the debug panel by the app\'s own marks', () => {
    expect(describeTarget(document.createElement('canvas'))).toBe('canvas')
    const card = document.createElement('div')
    card.setAttribute('data-tapdebug-zone', 'pipe-card')
    const x = document.createElement('button')
    x.setAttribute('aria-label', 'Yopish')
    card.appendChild(x)
    expect(describeTarget(x)).toBe('button "Yopish" @pipe-card')
    expect(describeTarget(null)).toBe('?')
  })
})
