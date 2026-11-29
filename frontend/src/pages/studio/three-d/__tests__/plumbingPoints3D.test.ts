import { describe, it, expect } from 'vitest'
import type { RoomGeometry } from '@/store/roomStore'
import * as THREE from 'three'
import { growWidth, hitTube, lineWidth, plumbingPointPose } from '../PlumbingPoints3D'

const g = { walls: [
  { id: 'A', length: 2500, elements: [] }, { id: 'B', length: 2000, elements: [] },
  { id: 'C', length: 2500, elements: [] }, { id: 'D', length: 2000, elements: [] },
] } as unknown as RoomGeometry

describe('plumbingPointPose', () => {
  it('a point in the middle of wall A at 0.7 m sits on the wall, at that height, facing into the room', () => {
    const p = plumbingPointPose({ id: 'p', kind: 'cold', wallId: 'A', positionMm: 1250, heightMm: 700 }, g)!
    expect(p.x).toBeCloseTo(0, 3)
    expect(p.y).toBeCloseTo(0.7, 3)
    expect(Math.abs(p.z)).toBeCloseTo(1.0 - 0.01, 2)
    // Facing into the room: its normal points toward the centre.
    expect(Math.sign(Math.cos(p.rotY))).toBe(-Math.sign(p.z))
  })

  it('in a scanned room it uses that room\'s own wall', () => {
    const poly = {
      walls: [{ id: '0', length: 3000, elements: [] }, { id: '1', length: 2000, elements: [] }, { id: '2', length: 3000, elements: [] }, { id: '3', length: 2000, elements: [] }],
      vertices: [[0, 0], [3000, 0], [3000, 2000], [0, 2000]],
    } as unknown as RoomGeometry
    const p = plumbingPointPose({ id: 'p', kind: 'drain', wallId: '1', positionMm: 1000, heightMm: 0 }, poly)!
    expect(Math.abs(p.x)).toBeCloseTo(1.5 - 0.01, 2)
  })
})

describe('hitTube', () => {
  // A trunk round three walls, 4 cm off them: the tube must hug it. A curved one (CatmullRom between the corners)
  // bowed up to 27 cm out, behind the wall, so a tap on a trunk went to the wall's ring (phone QA 2026-11-29 rasm 26).
  it('keeps every vertex within its radius of the straight polyline', () => {
    const pts: Array<[number, number, number]> = [[2.96, 0.2, 0.04], [0.04, 0.2, 0.04], [0.04, 0.2, 2.46], [2.96, 0.2, 2.46]]
    const g = hitTube(pts, 0.05)!
    const v = pts.map((q) => new THREE.Vector3(...q))
    const pos = g.getAttribute('position')
    const p = new THREE.Vector3(), q = new THREE.Vector3()
    let worst = 0
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i)
      let d = Infinity
      for (let k = 0; k < v.length - 1; k++) { new THREE.Line3(v[k], v[k + 1]).closestPointToPoint(p, true, q); d = Math.min(d, q.distanceTo(p)) }
      worst = Math.max(worst, d)
    }
    expect(worst).toBeLessThanOrEqual(0.05 + 1e-4)
  })
  it('covers the whole polyline, corner to corner', () => {
    const g = hitTube([[0, 0, 0], [2, 0, 0], [2, 0, 1]], 0.03)!
    g.computeBoundingBox()
    expect(g.boundingBox!.min.x).toBeLessThan(0.001)
    expect(g.boundingBox!.max.x).toBeGreaterThan(2)
    expect(g.boundingBox!.max.z).toBeGreaterThan(0.999)
  })
  it('is null for a polyline with no length', () => {
    expect(hitTube([[1, 0, 1], [1, 0, 1]], 0.03)).toBeNull()
  })
})

describe('growWidth', () => {
  // The growing line hands over to the static one in the same width: no 1 px thinning at the end (phone QA rasm 15).
  it('is the static line\'s width', () => {
    for (const d of [20, 50, 110]) expect(growWidth(d)).toBe(lineWidth(d))
  })
})
