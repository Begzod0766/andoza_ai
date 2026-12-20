/**
 * Review #23 (2026-12-20): in the app's iOS WebView the phone keyboard covered the bathroom panel's
 * «Balandligi, sm» field. The sheet now stands on the keyboard (read off window.visualViewport) and
 * the focused field is scrolled to the middle of the sheet's body.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { centerFieldIn, readKeyboardInset, useKeyboardInset } from './useKeyboardInset'

class FakeViewport extends EventTarget {
  height = 812
  offsetTop = 0
}

let vv: FakeViewport
beforeEach(() => {
  vv = new FakeViewport()
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 812 })
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 0 })
})
afterEach(() => { vi.restoreAllMocks() })

function keyboardUp(px: number) {
  vv.height = 812 - px
  act(() => { vv.dispatchEvent(new Event('resize')) })
}

function rect(top: number, height: number): DOMRect {
  return { top, height, bottom: top + height, left: 0, right: 375, width: 375, x: 0, y: top, toJSON: () => ({}) } as DOMRect
}

describe('readKeyboardInset', () => {
  it('is 0 with no keyboard, and the covered height with one', () => {
    expect(readKeyboardInset()).toEqual({ inset: 0, visibleHeight: 812 })
    vv.height = 476
    expect(readKeyboardInset()).toEqual({ inset: 336, visibleHeight: 476 })
  })

  it('ignores a toolbar-sized difference', () => {
    vv.height = 760
    expect(readKeyboardInset().inset).toBe(0)
  })

  it('takes away how far the page itself was scrolled up', () => {
    vv.height = 476
    vv.offsetTop = 100
    expect(readKeyboardInset().inset).toBe(236)
  })

  it('is 0 where there is no visualViewport', () => {
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined })
    expect(readKeyboardInset().inset).toBe(0)
  })
})

describe('centerFieldIn', () => {
  it('scrolls the container so the field sits in its middle', () => {
    const box = document.createElement('div')
    const field = document.createElement('input')
    box.getBoundingClientRect = () => rect(400, 300)
    field.getBoundingClientRect = () => rect(650, 40)
    box.scrollTop = 100
    centerFieldIn(box, field)
    expect(box.scrollTop).toBe(100 + (650 - 400 - (300 - 40) / 2))
  })
})

function Sheet() {
  const body = useRef<HTMLDivElement>(null)
  const { inset } = useKeyboardInset(body)
  return (
    <div data-testid="sheet" style={inset ? { bottom: inset } : undefined}>
      <div ref={body} data-testid="body">
        <input aria-label="Balandligi, sm" inputMode="decimal" />
      </div>
    </div>
  )
}

describe('useKeyboardInset', () => {
  it('lifts the sheet onto the keyboard and back down when it closes', () => {
    render(<Sheet />)
    expect(screen.getByTestId('sheet').style.bottom).toBe('')
    keyboardUp(336)
    expect(screen.getByTestId('sheet').style.bottom).toBe('336px')
    keyboardUp(0)
    expect(screen.getByTestId('sheet').style.bottom).toBe('')
  })

  it('brings the focused field back into view once the keyboard is up', () => {
    render(<Sheet />)
    const body = screen.getByTestId('body')
    const field = screen.getByLabelText('Balandligi, sm')
    body.getBoundingClientRect = () => rect(300, 200)
    field.getBoundingClientRect = () => rect(560, 40)   // below the body's visible part
    field.focus()
    body.scrollTop = 0
    keyboardUp(336)
    expect(body.scrollTop).toBe(560 - 300 - (200 - 40) / 2)
  })

  it('leaves a focused field outside the sheet alone', () => {
    render(<><Sheet /><input aria-label="other" /></>)
    const body = screen.getByTestId('body')
    body.getBoundingClientRect = () => rect(300, 200)
    screen.getByLabelText('other').focus()
    keyboardUp(336)
    expect(body.scrollTop).toBe(0)
  })
})
