import { describe, expect, it } from 'vitest'
import { apiGeometryToStoreGeometry, storeGeometryToApiGeometry } from '@/lib/apiRoomGeometry'
import { centredFloorOutline, scannedFloorOutline } from '@/lib/floorPolygon'
import { computeFloorArea } from '@/store/utils/geometryHelpers'
import type { RoomGeometry } from '@/store/types'

// A 5 x 5 m outline whose scanned floor is an L (20 m²) — RoomPlan's floor.
const RECT_M: [number, number][] = [[0, 0], [5, 0], [5, 5], [0, 5]]
const L_M: [number, number][] = [[0, 0], [5, 0], [5, 3], [2.5, 3], [2.5, 5], [0, 5]]
const walls = RECT_M.map((_, i) => ({ id: String(i), length: 5, elements: [] }))

function loaded(floor: [number, number][] | null = L_M): RoomGeometry {
  return apiGeometryToStoreGeometry({ walls, vertices: RECT_M, ...(floor ? { floor_polygon: floor } : {}) })!
}

describe('scanned floor outline', () => {
  it('comes into the store in millimetres, tied to the outline it was measured with', () => {
    const g = loaded()
    expect(scannedFloorOutline(g)).toEqual(L_M.map(([x, z]) => [x * 1000, z * 1000]))
  })

  it('is absent for a room without one, exactly as before', () => {
    const g = loaded(null)
    expect(g.floorPolygon).toBeUndefined()
    expect(scannedFloorOutline(g)).toBeNull()
    expect(storeGeometryToApiGeometry(g)).not.toHaveProperty('floor_polygon')
  })

  it('stops counting once the outline is edited', () => {
    const g = loaded()
    const moved: RoomGeometry = { ...g, vertices: g.vertices!.map(([x, z]) => [x === 5000 ? 6000 : x, z]) }
    expect(scannedFloorOutline(moved)).toBeNull()
    expect(storeGeometryToApiGeometry(moved)).not.toHaveProperty('floor_polygon')
  })

  it('goes back to the API in metres while the outline is unchanged', () => {
    expect(storeGeometryToApiGeometry(loaded()).floor_polygon).toEqual(L_M)
  })

  it('gives the floor area', () => {
    expect(computeFloorArea(loaded()) / 1e6).toBeCloseTo(20)
    expect(computeFloorArea(loaded(null)) / 1e6).toBeCloseTo(25)
  })

  it('is drawn in the shell’s centred metre frame', () => {
    // The shell centres on the vertex mean of the walls (2.5, 2.5 m here).
    expect(centredFloorOutline(loaded(), 2.5, 2.5)).toEqual(L_M.map(([x, z]) => [x - 2.5, z - 2.5]))
    expect(centredFloorOutline(loaded(null), 2.5, 2.5)).toBeNull()
  })

  it('ignores a floor with fewer than three points', () => {
    expect(loaded([[0, 0], [1, 1]]).floorPolygon).toBeUndefined()
  })
})
