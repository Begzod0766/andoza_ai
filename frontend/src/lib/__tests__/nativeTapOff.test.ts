import { describe, expect, it } from 'vitest'
import { nativeTapOff } from '@/lib/nativeTapOff'

function touch(type: string, target: Element): Event {
  const e = new Event(type, { bubbles: true, cancelable: true })
  target.dispatchEvent(e)
  return e
}

describe('nativeTapOff (#173)', () => {
  it('cancels the native tap of a touch on the scrim itself', () => {
    const scrim = document.createElement('div')
    document.body.appendChild(scrim)
    const off = nativeTapOff(scrim)
    expect(touch('touchstart', scrim).defaultPrevented).toBe(true)
    expect(touch('touchend', scrim).defaultPrevented).toBe(true)
    off()
    scrim.remove()
  })

  it('leaves a touch on a button inside the scrim alone, so the button still gets its click', () => {
    const scrim = document.createElement('div')
    const button = document.createElement('button')
    scrim.appendChild(button)
    document.body.appendChild(scrim)
    const off = nativeTapOff(scrim)
    expect(touch('touchstart', button).defaultPrevented).toBe(false)
    expect(touch('touchend', button).defaultPrevented).toBe(false)
    off()
    scrim.remove()
  })

  it('stops listening once removed', () => {
    const scrim = document.createElement('div')
    document.body.appendChild(scrim)
    nativeTapOff(scrim)()
    expect(touch('touchstart', scrim).defaultPrevented).toBe(false)
    scrim.remove()
  })
})
