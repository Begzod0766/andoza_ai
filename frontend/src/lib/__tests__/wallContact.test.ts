import { expect, it } from 'vitest'
import { Mesh, PlaneGeometry, Raycaster, Triangle, Vector3 } from 'three'
import { ceilingContactPlane, floorContactPlane, wallContactPlane } from '../wallContact'

function sample(geometry: PlaneGeometry, x: number, y: number) {
  const point = new Vector3(x - geometry.parameters.width / 2, y - geometry.parameters.height / 2, 1)
  const [hit] = new Raycaster(point, new Vector3(0, 0, -1)).intersectObject(new Mesh(geometry))
  // The subdivided surface must still be selectable and retain the original UVs.
  expect(hit.uv?.x).toBeCloseTo(x / geometry.parameters.width, 5)
  expect(hit.uv?.y).toBeCloseTo(y / geometry.parameters.height, 5)
  const { a, b, c } = hit.face!
  const { color } = geometry.attributes
  const triangle = new Triangle().setFromAttributeAndIndices(geometry.attributes.position, a, b, c)
  const weights = triangle.getBarycoord(hit.point, new Vector3())!
  return weights.x * color.getX(a) + weights.y * color.getX(b) + weights.z * color.getX(c)
}

it('darkens only actual room junctions and leaves the wallpaper neutral', () => {
  const wall = wallContactPlane(4, 2.7, 0, 0, 4, 2.7)
  expect(wall.attributes.position.count).toBeLessThanOrEqual(100)
  expect(sample(wall, 2, 1.3)).toBeCloseTo(1)
  expect(sample(wall, 0.45, 0.45)).toBeCloseTo(1)
  expect(sample(wall, 0.05, 1)).toBeCloseTo(sample(wall, 3.95, 1))
  expect(sample(wall, 0.05, 0.05)).toBeLessThan(sample(wall, 0.05, 1))
  expect(sample(wall, 2, 0.05)).toBeLessThan(sample(wall, 2, 2.65))
  for (const v of wall.attributes.color.array) {
    expect(v).toBeGreaterThanOrEqual(0.66)
    expect(v).toBeLessThanOrEqual(1)
  }
})

it('keeps the same shade across cuts around a window and a tile strip', () => {
  const whole = wallContactPlane(4, 2.7, 0, 0, 4, 2.7)
  const jamb = wallContactPlane(0.23, 1.4, 0, 0.9, 4, 2.7)
  const sill = wallContactPlane(1.2, 0.9, 0.23, 0, 4, 2.7)
  const strip = wallContactPlane(4, 0.18, 0, 0, 4, 2.7)
  expect(sample(jamb, 0.22999, 0.7)).toBeCloseTo(sample(whole, 0.23, 1.6), 4)
  expect(sample(sill, 0.00001, 0.89999)).toBeCloseTo(sample(whole, 0.23, 0.9), 4)
  expect(sample(strip, 2, 0.17999)).toBeCloseTo(sample(whole, 2, 0.18), 4)
  expect(sample(sill, 1.19999, 0.89999)).toBeCloseTo(1)
})

it('grounds a flat floor on all four sides without darkening the centre or stretching the texture', () => {
  const floor = floorContactPlane(4, 2.7)
  expect(floor.attributes.position.count).toBeLessThanOrEqual(100)
  expect(floor.parameters.width).toBeCloseTo(4.04)
  expect(floor.parameters.height).toBeCloseTo(2.74)
  const edge = sample(floor, 0.07, 1.37)
  expect(edge).toBeLessThan(0.9)
  expect(sample(floor, 3.97, 1.37)).toBeCloseTo(edge)
  expect(sample(floor, 2.02, 0.07)).toBeCloseTo(edge)
  expect(sample(floor, 2.02, 2.67)).toBeCloseTo(edge)
  expect(sample(floor, 0.07, 0.07)).toBeLessThan(edge)
  expect(sample(floor, 0.16, 1.37)).toBeGreaterThan(edge)
  expect(sample(floor, 0.43, 0.43)).toBeCloseTo(1)
  expect(sample(floor, 2.02, 1.37)).toBeCloseTo(1)
})

it('softens the ceiling perimeter symmetrically within its original selectable footprint', () => {
  const slab = ceilingContactPlane(4, 3)
  expect(slab.attributes.position.count).toBeLessThanOrEqual(100)
  expect(slab.parameters.width).toBe(4)
  expect(slab.parameters.height).toBe(3)
  expect(sample(slab, 2, 1.5)).toBeCloseTo(1)
  const edge = sample(slab, 0.05, 1.5)
  expect(edge).toBeLessThan(1)
  expect(sample(slab, 2, 2.95)).toBeCloseTo(edge)
  expect(sample(slab, 2, 0.05)).toBeCloseTo(edge)
  expect(sample(slab, 0.05, 0.05)).toBeLessThan(edge)
})
