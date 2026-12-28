import { expect, it } from 'vitest'
import * as THREE from 'three'
import { catalogScale, sellerAxes } from './catalogScale'

it('fits a quarter-turned shop upload to its listed footprint without stretching', () => {
  const source = new THREE.Mesh(new THREE.BoxGeometry(8, 10, 20))
  expect(catalogScale(source, { sizeM: { w: 2, d: 0.8, h: 1 }, modelYaw: 90 })).toBeCloseTo(0.1)
  expect(catalogScale(source, { sizeM: { w: 2, d: 0.8, h: 0 }, modelYaw: 90 })).toBeCloseTo(0.1)
  expect(catalogScale(source, { sizeM: { w: 2, d: 0.8, h: 0 } })).toBeCloseTo(0.01)
  expect(catalogScale(source, { sizeM: { w: 0, d: 0, h: 0 } })).toBeCloseTo(0.01)
})

it('resizes each axis of a confirmed GLB without altering the shared file or legacy models', () => {
  const source = new THREE.Mesh(new THREE.BoxGeometry(8, 10, 20))
  const entry = { sizeM: { w: 5.25, d: 0.6, h: 0.85 }, modelYaw: 90 as const }
  expect(sellerAxes(source, entry)).toBeNull()
  const exact = { ...entry, exactSize: true }
  const clone = source.clone()
  clone.scale.multiply(sellerAxes(source, exact)!)
  clone.rotateY(Math.PI / 2)
  const size = new THREE.Box3().setFromObject(clone, true).getSize(new THREE.Vector3())
  expect(size.x).toBeCloseTo(5.25)
  expect(size.y).toBeCloseTo(0.85)
  expect(size.z).toBeCloseTo(0.6)
  expect(source.scale.toArray()).toEqual([1, 1, 1])
  expect(sellerAxes(new THREE.Group(), exact)).toBeNull()
  expect(sellerAxes(source, { ...exact, sizeM: { ...entry.sizeM, h: 0 } })).toBeNull()
})
