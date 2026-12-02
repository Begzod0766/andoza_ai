/**
 * W1 (phone QA 2026-12-02): with a ring open, the first tap on the bottom row only closed the ring.
 * The scrim that closes it now hands the tap on to the button under it — and only to a button: a tap
 * on the 3D itself still just closes the ring, so it does not open the next surface's menu.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tapThrough } from '../tapThrough'
import { pageTrailingClick } from '../trailingClick'

const original = document.elementsFromPoint

afterEach(() => {
  document.body.innerHTML = ''
  document.elementsFromPoint = original
})

function stack(...els: Element[]) {
  document.elementsFromPoint = vi.fn(() => els)
}

describe('tapThrough', () => {
  it('clicks the button under the scrim', () => {
    const scrim = document.createElement('div')
    const button = document.createElement('button')
    const icon = document.createElement('span')
    button.appendChild(icon)
    document.body.append(button, scrim)
    const onClick = vi.fn()
    button.addEventListener('click', onClick)
    stack(scrim, icon, button, document.body)
    expect(tapThrough(10, 20, scrim)).toBe(true)
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(document.elementsFromPoint).toHaveBeenCalledWith(10, 20)
  })

  it('skips whatever is inside the scrim', () => {
    const scrim = document.createElement('div')
    const inner = document.createElement('button')
    scrim.appendChild(inner)
    const button = document.createElement('button')
    document.body.append(button, scrim)
    const innerClick = vi.fn()
    const onClick = vi.fn()
    inner.addEventListener('click', innerClick)
    button.addEventListener('click', onClick)
    stack(inner, scrim, button)
    tapThrough(0, 0, scrim)
    expect(innerClick).not.toHaveBeenCalled()
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('does nothing when the first thing under the scrim is not a control (the 3D canvas)', () => {
    const scrim = document.createElement('div')
    const canvas = document.createElement('canvas')
    const button = document.createElement('button')
    document.body.append(button, canvas, scrim)
    const onClick = vi.fn()
    button.addEventListener('click', onClick)
    stack(scrim, canvas, button)
    expect(tapThrough(0, 0, scrim)).toBe(false)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('leaves a disabled button alone', () => {
    const scrim = document.createElement('div')
    const button = document.createElement('button')
    button.disabled = true
    document.body.append(button, scrim)
    const onClick = vi.fn()
    button.addEventListener('click', onClick)
    stack(scrim, button)
    expect(tapThrough(0, 0, scrim)).toBe(false)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('is a no-op where elementsFromPoint is missing', () => {
    // @ts-expect-error -- simulating an engine without it
    document.elementsFromPoint = undefined
    expect(tapThrough(0, 0, document.createElement('div'))).toBe(false)
  })

  it("arms the page's one-shot guard for the finger's own trailing click", () => {
    const scrim = document.createElement('div')
    const button = document.createElement('button')
    document.body.append(button, scrim)
    const onClick = vi.fn()
    button.addEventListener('click', onClick)
    stack(scrim, button)
    tapThrough(0, 0, scrim)
    expect(onClick).toHaveBeenCalledTimes(1)
    // The finger's own click, which on a phone lands on the same button once the scrim is gone,
    // must not press it a second time; a script's click and a new press are trailingClick's tests.
    const guard = pageTrailingClick()
    expect(guard.shouldSwallow(Date.now())).toBe(true)
    // One-shot: the next click is a new tap.
    expect(guard.shouldSwallow(Date.now())).toBe(false)
  })
})
