import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CompressedTexture, NoColorSpace, TextureLoader, Texture, type WebGLRenderer } from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('URL', class extends URL { static createObjectURL = () => 'blob:worker' })
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const gpu = (astc = true) => ({
  extensions: { has: (key: string) => astc && key === 'WEBGL_compressed_texture_astc' },
} as unknown as WebGLRenderer)

it('binds one decoder to a loader even if it was preloaded before canvas setup', async () => {
  const { withOriginalFallback } = await import('../modelFallback')
  const { setupStudioBasis, studioBasis } = await import('../studioBasis')
  const gltf = { load: vi.fn(), setKTX2Loader: vi.fn() }
  withOriginalFallback(gltf)
  expect(gltf.setKTX2Loader).not.toHaveBeenCalled()
  const wrapped = gltf.load
  setupStudioBasis(gpu())
  const loader = studioBasis()!
  setupStudioBasis(gpu())
  withOriginalFallback(gltf)
  expect(gltf.load).toBe(wrapped)
  expect(gltf.setKTX2Loader).toHaveBeenCalledWith(loader)
  expect(loader.manager.resolveURL('blob:https://example.com/embedded')).toBe('blob:https://example.com/embedded')
  expect(loader.manager.resolveURL('basis_transcoder.wasm')).toMatch(/basis_transcoder.*wasm/)
})

it('does not opt into compressed wall maps without a high quality GPU format', async () => {
  const { setupStudioBasis, mobileWallLoader } = await import('../studioBasis')
  setupStudioBasis(gpu(false))
  expect(mobileWallLoader()).toBeUndefined()
})

it('keeps JPEG on desktops and metered connections', async () => {
  const { setupStudioBasis, mobileWallLoader } = await import('../studioBasis')
  setupStudioBasis(gpu())
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  expect(mobileWallLoader()).toBeUndefined()
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.stubGlobal('navigator', { connection: { saveData: true } })
  expect(mobileWallLoader()).toBeUndefined()
  vi.stubGlobal('navigator', { connection: { effectiveType: '3g' } })
  expect(mobileWallLoader()).toBeUndefined()
})

it('does not install a decoder when workers are unavailable', async () => {
  vi.stubGlobal('Worker', undefined)
  const { setupStudioBasis, studioBasis } = await import('../studioBasis')
  setupStudioBasis(gpu())
  expect(studioBasis()).toBeUndefined()
})

it('publishes the compressed pair once and preserves linear, world-anchored clones', async () => {
  const { setupStudioBasis, studioBasis } = await import('../studioBasis')
  setupStudioBasis(gpu())
  const loading = vi.spyOn(studioBasis()!, 'loadAsync').mockImplementation(async () => new CompressedTexture([], 4, 4))
  const wall = await import('../plasterMaterial')
  const notify = vi.fn()
  const unsubscribe = wall.subscribePlasterMaps(notify)
  expect(wall.plasterMapsReady()).toBe(false)
  expect(wall.plasterMapsReady()).toBe(false)
  await vi.waitFor(() => expect(notify).toHaveBeenCalledOnce())
  unsubscribe()
  expect(wall.plasterMapsReady()).toBe(true)
  expect(loading).toHaveBeenCalledTimes(2)
  const maps = wall.clonePlasterMapsFor(2, 3, 0.5, 0.25)
  expect(maps.normalMap).toBeInstanceOf(CompressedTexture)
  expect(maps.aoMap).toBe(maps.roughnessMap)
  expect(maps.normalMap.colorSpace).toBe(NoColorSpace)
  expect(maps.normalMap.offset.toArray()).toEqual([0.5, 0.25])
})

it('uses the JPEG fallback for both maps when one transcode fails', async () => {
  const { setupStudioBasis, studioBasis } = await import('../studioBasis')
  setupStudioBasis(gpu())
  vi.spyOn(studioBasis()!, 'loadAsync').mockResolvedValueOnce(new CompressedTexture([], 4, 4)).mockRejectedValueOnce(new Error())
  const jpeg = vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(() => new Texture({} as HTMLImageElement))
  const wall = await import('../plasterMaterial')
  expect(wall.plasterMapsReady()).toBe(false)
  await vi.waitFor(() => expect(wall.plasterMapsReady()).toBe(true))
  expect(jpeg.mock.calls.map(([url]) => url)).toEqual(['/textures/wall/nor_gl.jpg', '/textures/wall/arm.jpg'])
})

it('does not leave the wall waiting for a blocked worker', async () => {
  const { setupStudioBasis, studioBasis } = await import('../studioBasis')
  setupStudioBasis(gpu())
  vi.spyOn(studioBasis()!, 'loadAsync').mockImplementation(() => new Promise(() => {}))
  const jpeg = vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(() => new Texture({} as HTMLImageElement))
  const wall = await import('../plasterMaterial')
  vi.useFakeTimers()
  try {
    expect(wall.plasterMapsReady()).toBe(false)
    expect(jpeg).not.toHaveBeenCalled()
    vi.advanceTimersByTime(8000)
    expect(wall.plasterMapsReady()).toBe(true)
    expect(jpeg).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

it.each([['nor_gl', 768], ['arm', 512]] as const)('ships %s as linear UASTC with the complete mip chain', (name, edge) => {
  const data = readFileSync(join(process.cwd(), 'public/textures/wall', name + '.ktx2'))
  expect(data.subarray(0, 12).toString('hex')).toBe('ab4b5458203230bb0d0a1a0a')
  expect(data.readUInt32LE(20)).toBe(edge)
  expect(data.readUInt32LE(24)).toBe(edge)
  expect(data.readUInt32LE(40)).toBe(Math.floor(Math.log2(edge)) + 1)
  const dfd = data.readUInt32LE(48)
  expect(data[dfd + 12]).toBe(166)
  expect(data[dfd + 14]).toBe(1)
})
