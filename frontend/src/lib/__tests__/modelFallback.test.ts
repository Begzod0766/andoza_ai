import { afterEach, describe, it, expect, vi } from 'vitest'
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

describe('mobile model loading', () => {
  afterEach(() => vi.unstubAllGlobals())

  function deferredLoader(touch = true) {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: touch && query === '(pointer: coarse)' }))
    type Loader = Parameters<typeof withOriginalFallback>[0]
    const requests: Parameters<Loader['load']>[] = []
    const loader: Loader = {
      load(...args) {
        if (args[0] === 'bad.glb') throw new Error('Invalid request')
        requests.push(args)
      },
    }
    withOriginalFallback(loader)
    // drei installs Draco only after the extension is called.
    const setWorkerLimit = vi.fn()
    loader.dracoLoader = { setWorkerLimit }
    return { loader, requests, setWorkerLimit }
  }

  it('keeps only two models decoding and drains a full showroom in order', () => {
    const { loader, requests, setWorkerLimit } = deferredLoader()
    const loaded = vi.fn()
    const progress = vi.fn()
    const urls = Array.from({ length: 47 }, (_, i) => `/m/${i}.glb`)
    for (const url of urls) {
      withOriginalFallback(loader)
      loader.load(url, loaded, progress)
    }
    expect(setWorkerLimit).toHaveBeenCalledWith(2)
    // All the bytes arriving does not mean the GLB is ready to display.
    requests[0][2]?.(new ProgressEvent('progress', { loaded: 42, total: 42 }))
    expect(progress).toHaveBeenCalledOnce()
    expect(requests).toHaveLength(2)
    for (let i = 0; i < urls.length; i++) {
      expect(requests).toHaveLength(Math.min(i + 2, urls.length))
      const result = { scene: {}, url: urls[i] }
      requests[i][1](result)
      expect(loaded.mock.calls[i][0]).toBe(result)
    }
    expect(requests.map(([url]) => url)).toEqual(urls)
  })

  it('holds the slot for an original, releases it on failure and accepts a retry', () => {
    const { loader, requests } = deferredLoader()
    const loaded = vi.fn()
    const failed = vi.fn()
    loader.load('chair.opt.glb', loaded, undefined, failed)
    loader.load('bed.glb', loaded)
    loader.load('rug.glb', loaded)
    requests[0][3]?.(new Error('missing copy'))
    requests[0][3]?.(new Error('duplicate error'))
    expect(requests.map(([url]) => url)).toEqual(['chair.opt.glb', 'bed.glb', 'chair.glb'])
    const error = new Error('missing original')
    requests[2][3]?.(error)
    expect(failed).toHaveBeenCalledWith(error)
    expect(requests[3][0]).toBe('rug.glb')
    loader.load('chair.opt.glb', loaded)
    expect(requests).toHaveLength(4)
    requests[1][1]({})
    expect(requests[4][0]).toBe('chair.opt.glb')
    requests[4][1]({ scene: 'chair' })
    expect(loaded).toHaveBeenCalledWith({ scene: 'chair' })
  })

  it('advances after a queued loader throws synchronously and releases a slot only once', () => {
    const { loader, requests } = deferredLoader()
    const failed = vi.fn()
    for (const url of ['a.glb', 'b.glb', 'bad.glb', 'c.glb', 'd.glb']) {
      loader.load(url, vi.fn(), undefined, failed)
    }
    requests[1][1]({})
    requests[1][3]?.(new Error('late duplicate'))
    expect(failed).toHaveBeenCalledOnce()
    expect(failed).toHaveBeenCalledWith(new Error('Invalid request'))
    expect(requests.map(([url]) => url)).toEqual(['a.glb', 'b.glb', 'c.glb'])
  })

  it('leaves desktop parallelism unchanged', () => {
    const { loader, requests, setWorkerLimit } = deferredLoader(false)
    for (const url of ['a.glb', 'b.glb', 'c.glb']) loader.load(url, vi.fn())
    expect(requests).toHaveLength(3)
    expect(setWorkerLimit).not.toHaveBeenCalled()
  })

  it('reports a single continuous batch to the THREE manager used by panorama capture', async () => {
    const { LoadingManager } = await import('three')
    const { GLTFLoader } = await import('three-stdlib')
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const idle = vi.fn()
    const loader = new GLTFLoader(new LoadingManager(idle))
    withOriginalFallback(loader)
    const models = await Promise.all(['chair', 'desk', 'sofa', 'rug', 'lamp'].map(name => {
      const gltf = JSON.stringify({ asset: { version: '2.0' }, scenes: [{ name }], scene: 0 })
      return loader.loadAsync('data:application/json,' + encodeURIComponent(gltf))
    }))
    expect(models.map(model => model.scene.name)).toEqual(['chair', 'desk', 'sofa', 'rug', 'lamp'])
    expect(idle).toHaveBeenCalledOnce()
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
