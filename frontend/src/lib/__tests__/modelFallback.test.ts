import { describe, it, expect, vi } from 'vitest'
import { originalModelUrl, withOriginalFallback } from '../modelFallback'

describe('originalModelUrl', () => {
  it("gives the original of a compressed copy's URL", () => {
    expect(originalModelUrl('/media/furniture/617d.opt.glb')).toBe('/media/furniture/617d.glb')
    expect(originalModelUrl('https://andozaai.uz/media/furniture/a.opt.glb?v=2')).toBe('https://andozaai.uz/media/furniture/a.glb?v=2')
  })
  it('nothing for any other URL', () => {
    expect(originalModelUrl('/media/furniture/617d.glb')).toBeNull()
    expect(originalModelUrl('blob:http://x/abc')).toBeNull()
    expect(originalModelUrl('/models/opt.glb.png')).toBeNull()
  })
})

describe('withOriginalFallback', () => {
  /** A loader whose files are the given set; anything else 404s. */
  function fakeLoader(files: string[]) {
    const asked: string[] = []
    const loader = {
      load: (url: string, onLoad: (d: unknown) => void, _p?: unknown, onError?: (e: unknown) => void) => {
        asked.push(url)
        if (files.includes(url)) onLoad({ url })
        else onError?.(new Error(`404 ${url}`))
      },
    }
    return { loader, asked }
  }

  it('loads the original when the compressed copy is missing', () => {
    const { loader, asked } = fakeLoader(['/m/a.glb'])
    withOriginalFallback(loader)
    const onLoad = vi.fn(); const onError = vi.fn()
    loader.load('/m/a.opt.glb', onLoad, undefined, onError)
    expect(asked).toEqual(['/m/a.opt.glb', '/m/a.glb'])
    expect(onLoad).toHaveBeenCalledWith({ url: '/m/a.glb' })
    expect(onError).not.toHaveBeenCalled()
  })

  it('asks for nothing more when the copy is there', () => {
    const { loader, asked } = fakeLoader(['/m/a.opt.glb'])
    withOriginalFallback(loader)
    loader.load('/m/a.opt.glb', vi.fn(), undefined, vi.fn())
    expect(asked).toEqual(['/m/a.opt.glb'])
  })

  it('still fails for a plain GLB that is missing, and when both are', () => {
    const { loader } = fakeLoader([])
    withOriginalFallback(loader)
    const e1 = vi.fn(); const e2 = vi.fn()
    loader.load('/m/b.glb', vi.fn(), undefined, e1)
    loader.load('/m/c.opt.glb', vi.fn(), undefined, e2)
    expect(e1).toHaveBeenCalledTimes(1)
    expect((e2.mock.calls[0][0] as Error).message).toBe('404 /m/c.glb')
  })

  it('patches a loader once, however often it is handed in', () => {
    const { loader, asked } = fakeLoader([])
    withOriginalFallback(loader); withOriginalFallback(loader)
    loader.load('/m/d.opt.glb', vi.fn(), undefined, vi.fn())
    expect(asked).toEqual(['/m/d.opt.glb', '/m/d.glb'])
  })
})
