/**
 * W1 (phone QA 2026-12-02): with a ring open, the first tap on the bottom row only closed the ring.
 * The scrim that closes it now hands the tap on to the button under it — and only to a button: a tap
 * on the 3D itself still just closes the ring, so it does not open the next surface's menu.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tapThrough } from '../tapThrough'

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

  it('arms a one-shot guard for the browser\'s own trailing click, never for a script\'s', () => {
    const scrim = document.createElement('div')
    const button = document.createElement('button')
    document.body.append(button, scrim)
    const onClick = vi.fn()
    button.addEventListener('click', onClick)
    stack(scrim, button)
    const add = vi.spyOn(window, 'addEventListener')
    tapThrough(0, 0, scrim)
    // A capture-phase click listener on the window: the finger's own click, which on a phone lands on
    // the same button once the scrim is gone, must not press it a second time.
    expect(add).toHaveBeenCalledWith('click', expect.any(Function), true)
    const guard = add.mock.calls.find((c) => c[0] === 'click')![1] as (e: Event) => void
    add.mockRestore()
    // jsdom's events are never trusted: a script's click is let through.
    button.click()
    expect(onClick).toHaveBeenCalledTimes(2)
    // jsdom cannot make a trusted event, so the guard is handed a stand-in for the finger's click.
    const fingerClick = () => ({ isTrusted: true, stopImmediatePropagation: vi.fn(), preventDefault: vi.fn() })
    const trusted = fingerClick()
    guard(trusted as unknown as Event)
    expect(trusted.stopImmediatePropagation).toHaveBeenCalled()
    // One-shot: the next trusted click is a new tap.
    const next = fingerClick()
    const stopNext = next.stopImmediatePropagation
    guard(next as unknown as Event)
    expect(stopNext).not.toHaveBeenCalled()
  })
})
