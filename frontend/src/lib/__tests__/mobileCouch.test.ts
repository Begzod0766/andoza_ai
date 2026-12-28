import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { originalModelUrl } from '../modelFallback'

function couch(file: string) {
  const bytes = readFileSync('public/models/' + file)
  expect(bytes.readUInt32LE(8)).toBe(bytes.length)
  const jsonEnd = bytes.readUInt32LE(12) + 20
  const gltf = JSON.parse(bytes.toString('utf8', 20, jsonEnd))
  const binary = bytes.subarray(jsonEnd + 8)
  expect(binary.length).toBe(gltf.buffers[0].byteLength)
  return { bytes, gltf, binary }
}

it('keeps sofa mesh bytes, saved part IDs, UVs and material assignments identical on mobile', () => {
  const full = couch('couch_84.glb')
  const mobile = couch('couch_84.opt.glb')
  expect(mobile.bytes.length).toBeLessThan(full.bytes.length * 0.4)
  const { buffers, bufferViews, ...metadata } = full.gltf
  expect(mobile.gltf).toEqual({ ...metadata, buffers: mobile.gltf.buffers, bufferViews: mobile.gltf.bufferViews })
  expect(mobile.gltf.bufferViews.slice(0, 10)).toEqual(bufferViews.slice(0, 10))
  const mesh = (data: typeof full) => data.binary.subarray(0, data.gltf.bufferViews[10].byteOffset)
  expect(mesh(mobile).equals(mesh(full))).toBe(true)
  for (const [i, limit] of [1024, 1024, 512].entries()) {
    const { byteOffset, byteLength } = mobile.gltf.bufferViews[mobile.gltf.images[i].bufferView]
    expect(byteOffset % 4).toBe(0)
    const jpg = mobile.binary.subarray(byteOffset, byteOffset + byteLength)
    expect(jpg.readUInt16BE()).toBe(0xffd8)
    const frame = jpg.indexOf(Buffer.from([0xff, 0xc0]))
    expect(frame).toBeGreaterThan(0)
    expect(Math.max(jpg.readUInt16BE(frame + 5), jpg.readUInt16BE(frame + 7))).toBe(limit)
  }
})

it('requests the smaller sofa only on coarse pointers and retries the desktop asset', async () => {
  async function url(touch: boolean) {
    vi.resetModules()
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: touch && query === '(pointer: coarse)' }))
    const { FURNITURE_CATALOG } = await import('../furnitureCatalog')
    return FURNITURE_CATALOG.find(f => f.id === 'couch_84')!.modelPath
  }
  try {
    const desktop = await url(false)
    expect(desktop).toBe('/models/couch_84.glb?v=2')
    expect(originalModelUrl(await url(true))).toBe(desktop)
  } finally {
    vi.unstubAllGlobals()
    vi.resetModules()
  }
})
