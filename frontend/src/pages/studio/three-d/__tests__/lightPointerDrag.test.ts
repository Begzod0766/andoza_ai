import { describe, expect, it, vi } from 'vitest'
import { watchLightPress } from '../LightingComponents'

function send(type: string, x = 30, pointerId = 7, buttons = 1) {
  const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 10, buttons })
  Object.defineProperty(e, 'pointerId', { value: pointerId })
  document.body.dispatchEvent(e)
}

function press(enabled = true) {
  const controls = { enabled }
  const move = vi.fn()
  const finish = vi.fn()
  const cancel = watchLightPress({ pointerId: 7, clientX: 10, clientY: 10 }, controls, move, finish)
  return { controls, move, finish, cancel }
}

describe('mobile light drag', () => {
  it('handles quick taps synchronously even when an overlay consumes the release', () => {
    const { controls, move, finish } = press()
    document.body.addEventListener('pointerup', event => event.stopPropagation(), { once: true })
    send('pointermove', 14)
    send('pointerup', 14)
    send('pointermove', 150)
    send('pointerup', 150)
    expect(move).not.toHaveBeenCalled()
    expect(finish.mock.calls).toEqual([[false]])
    expect(controls.enabled).toBe(true)
  })

  it('only follows and commits the finger that pressed the light', () => {
    const { controls, move, finish } = press()
    send('pointermove', 90, 8)
    send('pointerup', 90, 8)
    expect(controls.enabled).toBe(false)
    send('pointermove', 20)
    send('pointerup', 20)
    expect(move).toHaveBeenCalledTimes(1)
    expect(finish.mock.calls).toEqual([[true]])
    expect(controls.enabled).toBe(true)
  })

  it('leaves zoom available and cancels the lamp move on a second touch', () => {
    const controls = { enabled: true, enableRotate: true }
    const finish = vi.fn()
    watchLightPress({ pointerId: 7, clientX: 10, clientY: 10 }, controls, vi.fn(), finish)
    expect(controls).toEqual({ enabled: true, enableRotate: false })
    send('pointermove')
    send('pointerdown', 90, 8)
    send('pointerup')
    expect(finish.mock.calls).toEqual([[false]])
    expect(controls).toEqual({ enabled: true, enableRotate: true })
  })

  it.each(['pointercancel', 'blur', 'unmount', 'lost buttons'])('cancels on %s without saving', reason => {
    const { controls, move, finish, cancel } = press(false)
    send('pointermove')
    if (reason === 'blur') window.dispatchEvent(new Event('blur'))
    else if (reason === 'unmount') cancel()
    else if (reason === 'lost buttons') send('pointermove', 100, 7, 0)
    else send(reason)
    send('pointermove', 120)
    send('pointerup')
    cancel()
    expect(move).toHaveBeenCalledTimes(1)
    expect(finish.mock.calls).toEqual([[false]])
    expect(controls.enabled).toBe(false)
  })
})
