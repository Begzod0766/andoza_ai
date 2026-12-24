import { expect, it } from 'vitest'
import { Group, Matrix4, Vector3 } from 'three'
import { contactMatrix } from './FloorShadows'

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
  expect(new Vector3().applyMatrix4(matrix).toArray()).toEqual([1.2, 0.004, 2])
  expect(new Vector3(1, 0, 0).applyMatrix4(matrix).z).toBeCloseTo(-2.32)
  item.visible = false
  expect(contactMatrix(matrix, item)).toBe(false)
  item.visible = true
  item.position.y = 0.2
  expect(contactMatrix(matrix, item)).toBe(false)
})
