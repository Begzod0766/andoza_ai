import { expect, it } from 'vitest'
import { Group, InstancedMesh, Matrix4, Vector3 } from 'three'
import { PLANK_THICKNESS } from '@/lib/floorGeometry'
import { contactMatrix, shadowMask, syncContacts } from './FloorShadows'

it('clips contact shadows at an L-shaped notch, independent of winding', () => {
  const room = { W: 6000, D: 4500, inner: null }
  expect(shadowMask({ ...room, outline: null })).toBeNull()
  const corners: [number, number][] = [[0, 0], [6000, 0], [6000, 1500], [3000, 1500], [3000, 4500], [0, 4500]]
  for (const outline of [corners, [...corners].reverse()]) {
    const mask = shadowMask({ ...room, outline })!
    const { width, data } = mask.image
    expect(data[50 * width + 330]).toBe(255)
    expect(data[200 * width + 100]).toBe(255)
    expect(data[200 * width + 330]).toBe(0)
    mask.dispose()
  }
})

it('tracks a shifted, rotated model and drops hidden and raised pieces', () => {
  const item = new Group(), pivot = new Group(), matrix = new Matrix4()
  item.add(pivot)
  expect(contactMatrix(matrix, item)).toBe(false)
  item.userData.floorContact = { width: 2, depth: 1, shift: 0.1 }
  pivot.userData.contactPivot = true
  pivot.rotation.y = Math.PI / 2
  pivot.scale.setScalar(2)
  item.position.set(1, 0, 2)
  expect(contactMatrix(matrix, item)).toBe(true)
  const origin = new Vector3().applyMatrix4(matrix)
  expect([origin.x, origin.z]).toEqual([1.2, 2])
  expect(origin.y).toBeGreaterThan(PLANK_THICKNESS - 0.004)
  expect(origin.y).toBeLessThan(0.01)
  expect(new Vector3(1, 0, 0).applyMatrix4(matrix).z).toBeCloseTo(-2.32)
  item.visible = false
  expect(contactMatrix(matrix, item)).toBe(false)
  item.visible = true
  item.position.y = 0.2
  expect(contactMatrix(matrix, item)).toBe(false)
})

it('keeps the instance buffer resident until the model actually moves', () => {
  const room = new Group(), item = new Group(), pivot = new Group(), matrix = new Matrix4()
  const layer = new InstancedMesh(undefined, undefined, 1)
  room.add(item, layer)
  item.add(pivot)
  item.userData.floorContact = { width: 1.9, depth: 0.9, shift: 0.1 }
  pivot.userData.contactPivot = true
  pivot.rotation.y = 0.36
  syncContacts(layer, matrix)
  const version = layer.instanceMatrix.version
  expect(version).toBeGreaterThan(0)
  syncContacts(layer, matrix)
  expect(layer.instanceMatrix.version).toBe(version)
  item.position.x = 0.15
  syncContacts(layer, matrix)
  expect(layer.instanceMatrix.version).toBe(version + 1)
  pivot.visible = false
  syncContacts(layer, matrix)
  expect(layer.count).toBe(0)
  pivot.visible = true
  syncContacts(layer, matrix)
  expect(layer.count).toBe(1)
  expect(layer.instanceMatrix.version).toBe(version + 1)
})
