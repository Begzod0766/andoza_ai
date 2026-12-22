import { expect, it } from 'vitest'
import { furnitureObstacles } from './furnitureObstacles'
import { footprintFree, resolveFurnitureMove } from '@/lib/furnitureCollision'
import { halfExtentsToBounds } from '@/lib/furnitureBounds'

// 5 x 4 m living room, rotated Loft sofa and Space coffee table on one rug.
const outline: [number, number][] = [[0, 0], [5000, 0], [5000, 4000], [0, 4000]]
const room = { W: 5000, D: 4000, inner: outline, outline }
const rotation = -Math.PI / 2
const pieces = ['sofa', 'table', 'rug1'].map(id => ({
  id, furniture_id: id, x: 0, y: 0, rotation,
}))
const catalog = [{ id: 'rug1', category: 'boshqa', name_uz: 'Gilam 1' }]
const sofa = { ...halfExtentsToBounds(1345.5, 551.5), rotation }
const table = { at: { x: 3020.5, z: 2000 }, box: { ...halfExtentsToBounds(805, 416.5), rotation } }
const start = { x: 4342.14, z: 2277.52 }

it('allows the rug below either solid piece without disabling other collisions', () => {
  expect(furnitureObstacles(pieces, 'sofa', catalog)).toEqual([pieces[1]])
  expect(furnitureObstacles(pieces, 'table', catalog)).toEqual([pieces[0]])
  expect(furnitureObstacles(pieces, 'rug1', catalog)).toEqual([])
  expect(furnitureObstacles([{ ...pieces[2], name: 'Gilam 1' }, pieces[0]], 'sofa', [])).toEqual([])
})

it('stops at both the wall and table during a rapid back-and-forth drag', () => {
  let at = start
  for (let i = 0; i < 50; i++) {
    at = resolveFurnitureMove(at, { x: 4900, z: 2000 }, sofa, room, [table])
    expect(at.x).toBeCloseTo(4448.5, 1)
    at = resolveFurnitureMove(at, table.at, sofa, room, [table])
    expect(at.x).toBeCloseTo(3988.5, 1)
    expect(footprintFree(at, sofa, room, [table])).toBe(true)
  }
})

it('does not swap a pre-existing overlap for a different invalid position', () => {
  const wall = { x: 4800, z: 2000 }
  expect(resolveFurnitureMove(table.at, wall, sofa, room, [table])).toEqual(table.at)
  expect(resolveFurnitureMove(wall, table.at, sofa, room, [table])).toEqual(wall)
  expect(resolveFurnitureMove(wall, start, sofa, room, [table])).toEqual(start)
})
