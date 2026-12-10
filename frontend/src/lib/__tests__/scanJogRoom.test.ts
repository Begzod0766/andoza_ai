/**
 * The room measured with an Android phone (prod 9fda9652, 2026-12-10): a
 * pillar-like jog sticking into the room (two outside corners in a row) and
 * one slanted wall. On the phone the cornice was cut wrong round the jog and
 * the floor beside it had black strips of under-slab where planks were missing.
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { polyEdges, mitreFactor } from '@/lib/polyEdges'
import { clipPieceToCells, convexCells } from '@/lib/floorGeometry'
import { apiGeometryToStoreGeometry, polygonEdgeLengthsMm } from '@/lib/apiRoomGeometry'
import { buildTrimGeometry, resolveTrim } from '@/lib/trimProfiles'

type V = [number, number]

// As stored on prod (metres). Walls 4 and 5 arrived as 0.51 m: the mobile app
// clamps every wall to at least that.
const VERTS: V[] = [[0, 0], [4.64, 0], [4.22, 2.99], [1.82, 2.99], [1.82, 2.28], [1.57, 2.28], [1.57, 2.54], [0, 2.54]]
const SENT = [4.64, 3.02, 2.4, 0.71, 0.51, 0.51, 1.57, 2.54]

const area = (p: V[]) => {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length]
    a += x1 * z2 - x2 * z1
  }
  return a / 2
}
const centred = (): V[] => {
  const cx = VERTS.reduce((s, [x]) => s + x, 0) / VERTS.length
  const cz = VERTS.reduce((s, [, z]) => s + z, 0) / VERTS.length
  return VERTS.map(([x, z]) => [x - cx, z - cz])
}

describe('wall lengths follow the outline', () => {
  it('rebuilds the clamped jog walls from the vertices', () => {
    const geo = apiGeometryToStoreGeometry({
      walls: SENT.map((length, i) => ({ id: String(i), length, elements: [] })),
      vertices: VERTS,
    })!
    const lengths = geo.walls.map((w) => w.length)
    expect(lengths[4]).toBe(250)
    expect(lengths[5]).toBe(260)
    expect(lengths[1]).toBe(Math.round(Math.hypot(420, 2990)))
  })

  it('leaves a legacy A/B/C/D rectangle on its own lengths', () => {
    expect(polygonEdgeLengthsMm(['A', 'B', 'C', 'D'], [[0, 0], [4100, 0], [4100, 3000], [0, 3000]])).toBeNull()
  })

  it('leaves walls that do not pair with the outline alone', () => {
    expect(polygonEdgeLengthsMm(['0', '1', '2'], [[0, 0], [1, 0], [1, 1], [0, 1]])).toBeNull()
  })
})

describe('cornice and skirting mitres', () => {
  const edges = polyEdges(centred(), SENT.map((_, i) => String(i)))

  it('cuts a 90° inside corner at 45° and runs the face past an outside corner', () => {
    // Vertex 4 (1.82, 2.28) and vertex 5 (1.57, 2.28) are the jog's outside
    // corners; vertex 6 (1.57, 2.54) is an ordinary inside one.
    expect(edges[3].mitreEnd).toBeCloseTo(-1)
    expect(edges[4].mitreStart).toBeCloseTo(-1)
    expect(edges[4].mitreEnd).toBeCloseTo(-1)
    expect(edges[5].mitreStart).toBeCloseTo(-1)
    expect(edges[5].mitreEnd).toBeCloseTo(1)
    expect(edges[6].mitreStart).toBeCloseTo(1)
  })

  it('meets a slanted wall at its own angle, the same from both sides', () => {
    // (4.64, 0) is an acute corner of the room, (4.22, 2.99) an obtuse one.
    const acute = Math.PI - Math.atan2(2.99, -0.42)
    const obtuse = Math.PI - acute
    expect(edges[0].mitreEnd).toBeCloseTo(1 / Math.tan(acute / 2))
    expect(edges[1].mitreStart).toBeCloseTo(1 / Math.tan(acute / 2))
    expect(edges[1].mitreEnd).toBeCloseTo(1 / Math.tan(obtuse / 2))
    expect(edges[2].mitreStart).toBeCloseTo(1 / Math.tan(obtuse / 2))
  })

  it('is the same whichever way the outline is wound', () => {
    expect(mitreFactor(1, 0, 0, 1, 1)).toBeCloseTo(1)
    expect(mitreFactor(1, 0, 0, -1, -1)).toBeCloseTo(1)
    expect(mitreFactor(1, 0, 0, -1, 1)).toBeCloseTo(-1)
  })

  it('a negative mitre carries the face of the run past its end', () => {
    const trim = resolveTrim(undefined, 'cornice')
    const extent = (m: number) => {
      const g = buildTrimGeometry({ def: trim.def, heightM: trim.heightM, widthM: trim.widthM, lengthM: 0.25, mitreStart: m, mitreEnd: m, flipY: true })
      g.computeBoundingBox()
      return (g.boundingBox as THREE.Box3).max.x
    }
    expect(extent(-1)).toBeGreaterThan(0.125 + trim.widthM * 0.9)
    expect(extent(1)).toBeCloseTo(0.125, 3)   // back face stays at the wall end
    expect(extent(0)).toBeCloseTo(0.125, 3)
  })
})

describe('the floor covers the whole room', () => {
  const room = centred()
  const cells = convexCells(room)

  it('splits the outline into convex cells that add up to it', () => {
    expect(cells.length).toBeGreaterThan(1)
    for (const c of cells) {
      for (let i = 0; i < c.length; i++) {
        const a = c[i], b = c[(i + 1) % c.length], d = c[(i + 2) % c.length]
        expect((b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0])).toBeGreaterThan(-1e-9)
      }
    }
    expect(cells.reduce((s, c) => s + area(c), 0)).toBeCloseTo(area(room), 6)
  })

  // A plank grid laid over the room's bounding box, straight and at 45°: the
  // kept parts must cover the room exactly — no strips missing by the jog.
  for (const angle of [0, Math.PI / 4, 0.3]) {
    it(`leaves no hole with planks at ${(angle * 180 / Math.PI).toFixed(0)}°`, () => {
      const L = 1.2, Wd = 0.2
      const c = Math.cos(angle), s = Math.sin(angle)
      let covered = 0
      for (let u = -4; u < 4; u += L) {
        for (let v = -4; v < 4; v += Wd) {
          const piece: V[] = ([[u, v], [u + L, v], [u + L, v + Wd], [u, v + Wd]] as V[])
            .map(([x, z]) => [x * c - z * s, x * s + z * c])
          for (const part of clipPieceToCells(piece, cells)) covered += area(part)
        }
      }
      // Slivers under 2 cm² are dropped by design; a handful can go.
      expect(covered).toBeGreaterThan(area(room) - 0.003)
      expect(covered).toBeLessThan(area(room) + 1e-6)
    })
  }

  it('keeps a plank that only crosses a cell seam in one piece', () => {
    // Along z = −0.8 (well in front of the jog), straddling the seam line x
    // through the jog's corners.
    const [jx] = room[4]
    const piece: V[] = [[jx - 0.5, -0.9], [jx + 0.5, -0.9], [jx + 0.5, -0.7], [jx - 0.5, -0.7]]
    expect(clipPieceToCells(piece, cells)).toHaveLength(1)
  })

  it('wraps a plank round the jog instead of dropping it', () => {
    // A plank across the jog's face: the part beside the jog must stay.
    const [x4, z4] = room[4], [x5] = room[5]
    const piece: V[] = [[x5 - 0.6, z4 - 0.05], [x4 + 0.6, z4 - 0.05], [x4 + 0.6, z4 + 0.15], [x5 - 0.6, z4 + 0.15]]
    const parts = clipPieceToCells(piece, cells)
    const kept = parts.reduce((s, p) => s + area(p), 0)
    // Whole plank minus the bit inside the jog (0.25 × 0.15).
    expect(kept).toBeCloseTo(area(piece) - 0.25 * 0.15, 6)
    void x5
  })
})
