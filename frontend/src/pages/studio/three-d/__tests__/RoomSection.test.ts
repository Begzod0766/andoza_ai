import { describe, expect, it } from 'vitest'
import { Mesh, Raycaster, Vector3 } from 'three'
import { polyEdges } from '@/lib/polyEdges'
import { roomCutOutline } from '@/lib/roomCutOutline'
import { buildCutEdges } from '../RoomSection'
import { CUT_EDGE_M, WALL_T } from '../constants'

const footprint = [[-2, -1], [2, -1], [2, 1], [-2, 1]] as const
const noCut = new Set<string>()

describe('architectural section', () => {
  it('extends out under the walls, with the same mitres for either winding', () => {
    expect(WALL_T).toBe(0)
    const expected = [[-2.08, -1.08], [2.08, -1.08], [2.08, 1.08], [-2.08, 1.08]]
    expect(roomCutOutline(footprint)).toEqual(expected)
    expect(roomCutOutline([...footprint].reverse())).toEqual(expected.reverse())
    expect(roomCutOutline([footprint[0], ...footprint]).slice(1)).toEqual(roomCutOutline(footprint))
  })

  it('keeps diagonal offsets and avoids spikes and folded mitres in a narrow recess', () => {
    const diamond = roomCutOutline([[0, -1], [1, 0], [0, 1], [-1, 0]])
    expect(diamond[1][0]).toBeCloseTo(1 + CUT_EDGE_M * Math.SQRT2)
    const notch = roomCutOutline([[0, 0], [2, 0], [2, 1], [1, 1], [1, 1.04], [2, 1.04], [2, 2], [0, 2]])
    expect(notch[2][1]).toBeLessThan(notch[5][1])
    expect(notch[3][1]).toBeLessThan(notch[4][1])
    expect(notch[3][0]).toBeGreaterThan(1)
    const needle = roomCutOutline([[0, 0], [8, 0], [0, 0.02]])
    expect(needle[1][0] - 8).toBeLessThanOrEqual(CUT_EDGE_M * 4 + 1e-8)
  })

  for (const [label, points] of [['forward', footprint], ['reverse', [...footprint].reverse()]] as const) {
    it('only caps standing walls and the visible ceiling (' + label + ')', () => {
      const { geometry, update } = buildCutEdges(points, polyEdges(points, []), 3)
      // Test front-face orientation with a plain mesh. The app disables
      // raycasts altogether on the actual section mesh.
      const mesh = new Mesh(geometry)
      const eye = new Vector3(0, 1.5, 5)
      const visible = (x: number, y: number, z: number) =>
        new Raycaster(eye, new Vector3(x, y, z).sub(eye).normalize()).intersectObject(mesh).length > 0
      update(eye, noCut, false)
      expect(geometry.drawRange.count).toBe(6 * 6)
      expect(visible(-2.04, 1, 1.04)).toBe(true)
      expect(visible(2.04, 1, 1.04)).toBe(true)
      expect(visible(0, 3.04, 1)).toBe(true)
      expect(visible(0, 1.5, 0)).toBe(false)
      const version = geometry.index!.version
      eye.z = 4
      update(eye, noCut, false)
      expect(geometry.index!.version).toBe(version)
      eye.y = 6
      update(eye, noCut, false)
      expect(geometry.drawRange.count).toBe(5 * 6)
      expect(visible(0, 3, -1.04)).toBe(true)
      expect(visible(0, 3, 1)).toBe(false)
      expect(visible(0, 0, 0)).toBe(false)
      eye.set(0, 1.5, 0)
      update(eye, noCut, false)
      expect(geometry.drawRange.count).toBe(4 * 6)
      expect(visible(0, 3, -1.04)).toBe(false)
      expect(visible(0, 1.5, 1)).toBe(false)
    })
  }

  it('keeps the roof open in cutaway and caps only the exposed ends', () => {
    const { geometry, update } = buildCutEdges(footprint, polyEdges(footprint, ['A','B','C','D']), 3)
    const eye = new Vector3(0, 1.5, 5)
    update(eye, new Set(['B']), true)
    expect(geometry.drawRange.count).toBe(4 * 6)
    const used = geometry.index!.array.slice(0, geometry.drawRange.count)
    expect(Math.max(...Array.from(used, i => geometry.attributes.position.getY(i)))).toBe(3)
    update(eye, new Set(['A', 'B', 'C', 'D']), true)
    expect(geometry.drawRange.count).toBe(0)
  })
})
