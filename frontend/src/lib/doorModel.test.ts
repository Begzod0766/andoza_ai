import { expect, it } from 'vitest'
import * as THREE from 'three'
import { fitDoorModel } from './doorModel'

it('centres an offset GLB, corrects yaw and mirrors the handle without changing the cached source', () => {
  const source = new THREE.Mesh(new THREE.BoxGeometry(5, 200, 90))
  source.position.set(35, 5, -55)
  for (const side of [1, -1] as const) {
    const model = fitDoorModel(source, 90, 0.8, 2.1, side)
    const bounds = new THREE.Box3().setFromObject(model)
    const size = bounds.getSize(new THREE.Vector3())
    expect(size.x).toBeCloseTo(0.8)
    expect(size.y).toBeCloseTo(2.1)
    expect(bounds.getCenter(new THREE.Vector3()).length()).toBeCloseTo(0)
    expect(Math.sign(model.scale.x)).toBe(side)
  }
  expect(source.parent).toBeNull()
  expect(source.position.toArray()).toEqual([35, 5, -55])
})
