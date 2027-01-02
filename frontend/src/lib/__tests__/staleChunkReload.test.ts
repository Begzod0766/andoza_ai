import { describe, it, expect, vi, beforeEach } from 'vitest'
import { onBeforeReload } from '../safeReload'
import { appUpdate } from '../appUpdate'
import { installStaleChunkReload } from '../staleChunkReload'

function fire(win: Window) {
  const e = new Event('vite:preloadError', { cancelable: true })
  win.dispatchEvent(e)
  return e
}

const outside = { openWork: () => false }

describe('installStaleChunkReload', () => {
  beforeEach(() => sessionStorage.clear())

  it('keeps Studio open on intermittent failures even while the browser reports a connection', () => {
    const previous = location.href
    const reload = vi.fn()
    const reloadKeeping = vi.fn(async () => true)
    const off = installStaleChunkReload({ reload, reloadKeeping })
    try {
      history.replaceState(null, '', '/studio/room-1/ichkarida')
      expect(fire(window).defaultPrevented).toBe(true)
      expect(fire(window).defaultPrevented).toBe(true)
      expect(appUpdate.get()).toBe(true)
      expect(reload).not.toHaveBeenCalled()
      expect(reloadKeeping).not.toHaveBeenCalled()
      appUpdate.apply()
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      history.replaceState(null, '', previous)
      off()
      appUpdate.reset()
    }
  })

  it('does not use the deploy retry while offline or replace an offered worker update', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const activate = vi.fn()
    const reload = vi.fn()
    const off = installStaleChunkReload({ ...outside, reload })
    try {
      appUpdate.offer(activate)
      expect(fire(window).defaultPrevented).toBe(true)
      expect(reload).not.toHaveBeenCalled()
      appUpdate.apply()
      expect(activate).toHaveBeenCalledTimes(1)
      online.mockReturnValue(true)
      fire(window)
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      online.mockRestore()
      off()
      appUpdate.reset()
    }
  })

  it('reloads once when a page chunk of the old build is gone after a deploy', () => {
    const reload = vi.fn()
    const off = installStaleChunkReload({ ...outside, reload, now: () => 1_000_000 })
    const e = fire(window)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(e.defaultPrevented).toBe(true)
    off()
  })

  it('does not loop: a second failure right after the reload shows the error instead', () => {
    const reload = vi.fn()
    let t = 1_000_000
    const off = installStaleChunkReload({ ...outside, reload, now: () => t })
    fire(window)
    t += 5_000
    const e = fire(window)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(e.defaultPrevented).toBe(false)
    t += 60_000
    fire(window)
    expect(reload).toHaveBeenCalledTimes(2)
    off()
  })

  it('with a page\'s work open (a /mebel project), the reload waits until it is saved', async () => {
    const reload = vi.fn()
    let saved = () => {}
    const off = onBeforeReload(() => new Promise<boolean>((r) => { saved = () => r(true) }))
    const uninstall = installStaleChunkReload({ reload, now: () => 1_000_000 })
    fire(window)
    await Promise.resolve()
    expect(reload).not.toHaveBeenCalled()
    saved()
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    off(); uninstall()
  })

  it('still reloads when session storage throws', () => {
    const reload = vi.fn()
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    const off = installStaleChunkReload({ ...outside, reload, now: () => 1_000_000 })
    fire(window)
    expect(reload).toHaveBeenCalledTimes(1)
    get.mockRestore()
    off()
  })

  it('in another editor it saves and keeps the work before reloading, never a bare reload', async () => {
    const reload = vi.fn()
    const reloadKeeping = vi.fn(async () => true)
    const offer = vi.fn()
    const off = installStaleChunkReload({ openWork: () => true, reload, reloadKeeping, offer, now: () => 1_000_000 })
    const e = fire(window)
    expect(e.defaultPrevented).toBe(true)
    expect(reloadKeeping).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(offer).not.toHaveBeenCalled()
    off()
  })

  it('when another editor cannot save, it stays and offers the update instead', async () => {
    const reload = vi.fn()
    const offer = vi.fn()
    const off = installStaleChunkReload({ openWork: () => true, reload, reloadKeeping: async () => false, offer, now: () => 1_000_000 })
    fire(window)
    await new Promise((r) => setTimeout(r, 0))
    expect(offer).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
    off()
  })
})
