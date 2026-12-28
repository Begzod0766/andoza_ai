import * as T from 'three'
import { it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { applyColorOverrides, finishDiningSet, tabletopGeometry } from '../diningSetFinish'

it('uses a continuous tabletop grain and keeps the GLB geometry immutable', () => {
  const base = new T.BoxGeometry(920, 40, 960)
  const original = base.attributes.uv.array.slice()
  const left = new T.Mesh(base, new T.MeshStandardMaterial({ name: 'wire_115115115' }))
  left.name = 'Object010'
  const load = vi.spyOn(T.TextureLoader.prototype, 'load').mockReturnValue(new T.Texture())
  try {
    finishDiningSet(left)
    expect(left.geometry).toBe(tabletopGeometry(base))
    expect(left.geometry).not.toBe(base)
    expect(base.attributes.uv.array).toEqual(original)
    expect(left.material.map?.colorSpace).toBe(T.SRGBColorSpace)
    const initial = left.material.color.clone()
    applyColorOverrides(left, { '*': '#245678' })
    expect(left.material.color.getHex()).toBe(0x245678)
    applyColorOverrides(left)
    expect(left.material.color).toEqual(initial)
  } finally { load.mockRestore() }
})

it('restores a previous named tint while preserving uploaded textures', () => {
  const fabric = new T.MeshStandardMaterial({ name: 'Fabric', map: new T.Texture(), color: 0xaa4466 })
  const legs = new T.MeshStandardMaterial({ name: 'Legs', color: 0x2e3210 })
  const root = new T.Mesh(new T.BoxGeometry(), [fabric, legs])
  applyColorOverrides(root, { '*': '#abcdef', Fabric: '#992200' })
  expect(fabric.color.getHex()).toBe(0x992200)
  expect(legs.color.getHex()).toBe(0xabcdef)
  applyColorOverrides(root, { '*': '#ffffff' })
  expect(fabric.color.getHex()).toBe(0xaa4466)
  applyColorOverrides(root)
  expect(legs.color.getHex()).toBe(0x2e3210)
})

it('keeps the saved sofa footprint, fabric and wood parts, and a bounded triangle count', () => {
  const bytes = readFileSync('public/models/couch_84.glb')
  const glb = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'))
  const parts = glb.meshes[0].primitives
  expect(parts).toHaveLength(2)
  const bounds = new T.Box3()
  let triangles = 0
  for (const [i, part] of parts.entries()) {
    expect(glb.materials[part.material].name).toBe(['Fabric', 'Wood'][i])
    const position = glb.accessors[part.attributes.POSITION]
    const uv = glb.accessors[part.attributes.TEXCOORD_0]
    expect(uv.count).toBe(position.count)
    bounds.expandByPoint(new T.Vector3().fromArray(position.min))
    bounds.expandByPoint(new T.Vector3().fromArray(position.max))
    triangles += glb.accessors[part.indices].count / 3
  }
  expect(triangles).toBeLessThan(25000)
  const size = bounds.getSize(new T.Vector3())
  expect(size.x).toBeCloseTo(2.1, 3)
  expect(size.y).toBeCloseTo(0.8, 3)
  expect(size.z).toBeCloseTo(0.9, 3)
})
