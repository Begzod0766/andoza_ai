import { expect, it } from 'vitest'
import * as THREE from 'three'
import { catalogScale } from './catalogScale'

it('fits a quarter-turned shop upload to its listed footprint without stretching', () => {
  const source = new THREE.Mesh(new THREE.BoxGeometry(8, 10, 20))
  expect(catalogScale(source, { sizeM: { w: 2, d: 0.8, h: 1 }, modelYaw: 90 })).toBeCloseTo(0.1)
  expect(catalogScale(source, { sizeM: { w: 2, d: 0.8, h: 0 }, modelYaw: 90 })).toBeCloseTo(0.1)
  expect(catalogScale(source, { sizeM: { w: 2, d: 0.8, h: 0 } })).toBeCloseTo(0.01)
  expect(catalogScale(source, { sizeM: { w: 0, d: 0, h: 0 } })).toBeCloseTo(0.01)
})
