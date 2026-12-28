import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { releaseStudioSurfaces, toStudioMaterial } from '../modelMaterials'
import { studioBudget } from '@/pages/studio/three-d/studioQuality'
import { makeGltfLoader } from '../studioGltfLoader'

const geometry = new T.BoxGeometry()
const view = (s: T.MeshStandardMaterial, options: Parameters<typeof toStudioMaterial>[1] = {}) =>
  toStudioMaterial(s, { geometry, ...options }) as T.MeshStandardMaterial

describe('Studio model surfaces', () => {
  it('allows an ORM pack, including AO on an authored second UV set only', () => {
    const orm = new T.Texture(), ao = orm.clone()
    ao.channel = 1
    const source = new T.MeshStandardMaterial({ metalness: 0.7, roughness: 0.6, normalMap: new T.Texture(),
      aoMap: ao, roughnessMap: orm, metalnessMap: orm })
    const simple = view(source)
    expect(simple.metalnessMap).toBe(orm)
    expect(simple.roughnessMap).toBe(orm)
    expect(simple.metalness).toBeCloseTo(0.7)
    expect(simple.roughness).toBeCloseTo(0.6)
    expect(simple.aoMap).toBeNull()
    const dual = geometry.clone()
    dual.setAttribute('uv1', dual.getAttribute('uv'))
    const enhanced = view(source, { tier: 'ultra', geometry: dual })
    expect(enhanced.aoMap).toBe(ao)
    expect(enhanced.aoMapIntensity).toBeLessThan(1)
    expect(enhanced.normalScale.x).toBeCloseTo(0.8)
    expect(source.normalScale.x).toBe(1)
  })

  it('rejects base colour, non-linear, invalid UV and ambiguous normal inputs', () => {
    const bad = new T.Texture(), gamma = new T.Texture()
    gamma.colorSpace = T.SRGBColorSpace
    const s = new T.MeshStandardMaterial({ map: bad, metalnessMap: bad, roughnessMap: gamma,
      metalness: 1, normalMap: gamma })
    expect(view(s).metalness).toBe(0)
    expect(view(s).roughnessMap).toBeNull()
    expect(view(s).normalMap).toBeNull()
    s.normalMap = s.roughnessMap = new T.Texture()
    expect(view(s).normalMap).toBeNull()
    expect(view(s).roughnessMap).toBeNull()
    s.normalMap = new T.Texture()
    expect(view(s, { geometry: new T.BufferGeometry() }).normalMap).toBeNull()
  })

  it('detects conflicts across transforms and accepts a valid second normal UV', () => {
    const color = new T.Texture()
    const s = new T.MeshStandardMaterial({ map: color, roughnessMap: color.clone(), normalMap: color.clone() })
    expect(view(s).roughnessMap).toBeNull()
    expect(view(s).normalMap).toBeNull()
    const uv = geometry.clone()
    uv.setAttribute('uv1', uv.getAttribute('uv'))
    s.normalMap = new T.Texture()
    s.normalMap.channel = 1
    expect(view(s, { geometry: uv }).normalMap).toBe(s.normalMap)
    expect(view(s).normalMap).toBeNull()
  })

  it.each(['Fabric', 'Leather', 'Wood', 'Gilam'])('shares seamless %s detail but keeps each tint independent', name => {
    const s = new T.MeshStandardMaterial({ name, color: 0x448811 })
    const a = view(s), b = view(s, { tier: 'ultra' })
    expect(a.normalMap).toBeInstanceOf(T.DataTexture)
    expect(a.roughnessMap).toBeInstanceOf(T.DataTexture)
    expect(a.normalMap).toBe(b.normalMap)
    expect(a.normalMap!.wrapS).toBe(T.RepeatWrapping)
    expect(a.normalScale.x).toBeLessThan(b.normalScale.x)
    expect(view(s, { tier: 'mobile' }).normalMap).toBeNull()
    a.color.setHex(0x040506)
    expect(s.color.getHex()).toBe(0x448811)
    expect(b.color.getHex()).toBe(0x448811)
    const free = vi.spyOn(a, 'dispose')
    const keep = vi.spyOn(a.normalMap!, 'dispose')
    releaseStudioSurfaces(new T.Mesh(geometry, [a, b]))
    expect(free).toHaveBeenCalledOnce()
    expect(keep).not.toHaveBeenCalled()
    keep.mockRestore()
  })

  it('limits material inference to named slots and leaves authored details intact', () => {
    const s = new T.MeshStandardMaterial({ name: 'wire_088144225' })
    expect(view(s).metalness).toBe(0)
    expect(view(s, { model: 'boconcept_hauge_table' }).metalness).toBeGreaterThan(0.5)
    s.name = 'fabric'
    s.normalMap = new T.Texture()
    expect(view(s).normalMap).toBe(s.normalMap)
    expect(view(s).roughnessMap).toBeNull()
  })

  it('reserves transmission for Ultra, with a transparent fallback', () => {
    const glass = new T.MeshPhysicalMaterial({ name: 'glass', transmission: 0.9, clearcoat: 0.5 })
    const ultra = view(glass, { tier: 'ultra' }) as T.MeshPhysicalMaterial
    const mobile = view(glass, { tier: 'mobile' }) as T.MeshPhysicalMaterial
    expect(ultra.transmission).toBeCloseTo(0.9)
    expect(ultra.clearcoat).toBeCloseTo(0.5)
    expect(mobile.transmission).toBe(0)
    expect(mobile.clearcoat).toBe(0)
    expect(mobile.opacity).toBeLessThan(0.5)
    expect(glass.opacity).toBe(1)
  })

  it('limits the mobile profile on desktop and after a sustained decline', () => {
    expect(studioBudget(false, 1, 0, true)).toEqual({ dpr: [1, 1.5], contact: false })
    expect(studioBudget(true, 1, 2, true)).toEqual({ dpr: 1, contact: false })
  })

  it('uses matching Draco glTF decoder files for imports and the built-in table', () => {
    const loader = makeGltfLoader() as unknown as { dracoLoader: { decoderPath: string } }
    for (const file of ['draco_decoder.js', 'draco_decoder.wasm', 'draco_wasm_wrapper.js']) {
      const actual = readFileSync('public' + loader.dracoLoader.decoderPath + file)
      const expected = readFileSync('node_modules/three/examples/jsm/libs/draco/gltf/' + file)
      expect(actual.equals(expected)).toBe(true)
    }
  })
})
