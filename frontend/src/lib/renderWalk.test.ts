import { describe, expect, it } from 'vitest'
import { projectRoom } from './renderWalk'

describe('render walk', () => {
  const room = { W: 4000, D: 5000, inner: null, outline: null }
  it('translates along the viewing direction regardless of the seam and limits displacement', () => {
    for (const seam of [0, 1.2, -2]) {
      const walk = projectRoom(room, [], 2.7, seam)
      expect(walk.step(0, 1).z).toBeCloseTo(-.32)
      expect(walk.step(0, -1).length()).toBeCloseTo(0)
      expect(walk.step(Math.PI / 2, 1).x).toBeCloseTo(-.32)
      walk.step(Math.PI / 2, 1)
      expect(walk.step(Math.PI / 2, 1).length()).toBeCloseTo(.64)
      walk.reset()
      expect(walk.step(0, -1).z).toBeCloseTo(.32)
      walk.mesh.dispose()
    }
  })
  it('stops before a wall even within the movement radius', () => {
    const walk = projectRoom({ ...room, D: 1200 }, [], 2.7, 0)
    walk.step(0, 1)
    expect(walk.step(0, 1).length()).toBeLessThanOrEqual(.4)
    walk.mesh.dispose()
  })
})
