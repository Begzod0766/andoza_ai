import { describe, expect, it } from 'vitest'
import { apiGeometryToStoreGeometry, storeGeometryToApiGeometry } from '@/lib/apiRoomGeometry'
import { apiHingeToStore, signedOpenAngle, storeHingeToApi, wallStartIsLeft } from '@/lib/doorKinds'
import { wallFramesFromVertices } from '@/components/studio/DoorLeaves'
import type { RoomPayloadGeometry } from '@/store/types'

/**
 * The scanner says a door's hinge is at the wall's `start` (vertices[i]) or
 * `end`; the studio says `left`/`right` as seen from inside. An ARCore
 * outline may wind either way, so the same physical door can arrive as
 * `start` on a CCW outline and `end` on the CW one — and must come out with
 * the same left/right both times.
 */

// A 4 × 3 m room, as an L-free pentagon so it is never the A/B/C/D rectangle:
// (0,0) → (4,0) → (4,3) → (2,3.5) → (0,3), metres. Counter-clockwise in x/z.
const CCW: [number, number][] = [[0, 0], [4, 0], [4, 3], [2, 3.5], [0, 3]]
const CCW_IDS = ['w0', 'w1', 'w2', 'w3', 'w4']
// The same outline traced the other way. Edge w0 (0,0)→(4,0) becomes the edge
// (4,0)→(0,0), which is index 4 of the reversed list.
const CW: [number, number][] = [...CCW].reverse()
const CW_IDS = ['c0', 'c1', 'c2', 'c3', 'c4']

function room(
  vertices: [number, number][],
  ids: string[],
  doorWall: string,
  door: Record<string, unknown>,
): RoomPayloadGeometry {
  return {
    walls: ids.map((id, i) => {
      const [x1, z1] = vertices[i]
      const [x2, z2] = vertices[(i + 1) % vertices.length]
      return {
        id,
        length: Math.hypot(x2 - x1, z2 - z1),
        elements: id === doorWall ? [{ type: 'eshik', width: 0.9, height: 2.0, position: 0.25, ...door }] : [],
      }
    }),
    vertices,
  }
}

/** Ground truth from the renderer's own frame: local −X (where DoorLeaves
 *  hangs a 'left' leaf) points at the start corner iff local +X runs with
 *  the position axis. */
function frameSaysStartIsLeft(vertices: [number, number][], ids: string[], wallId: string): boolean {
  const mm = vertices.map(([x, z]) => [x * 1000, z * 1000] as [number, number])
  const f = wallFramesFromVertices(mm, ids).find((w) => w.id === wallId)!
  return Math.cos(f.yaw) * f.ux + -Math.sin(f.yaw) * f.uz > 0
}

describe('wallStartIsLeft', () => {
  it('matches the 3D leaf frame on every wall, for both windings', () => {
    for (const [verts, ids] of [[CCW, CCW_IDS], [CW, CW_IDS]] as const) {
      const mm = verts.map(([x, z]) => [x * 1000, z * 1000] as [number, number])
      for (const id of ids) {
        expect(wallStartIsLeft({ walls: ids.map((i) => ({ id: i })), vertices: mm }, id)).toBe(
          frameSaysStartIsLeft(verts, ids, id),
        )
      }
    }
  })

  it('is true on a CCW outline and false on a CW one', () => {
    expect(wallStartIsLeft({ walls: CCW_IDS.map((id) => ({ id })), vertices: CCW }, 'w0')).toBe(true)
    expect(wallStartIsLeft({ walls: CW_IDS.map((id) => ({ id })), vertices: CW }, 'c0')).toBe(false)
  })

  it('follows the legacy rectangle frames: A and B start on the left, C and D on the right', () => {
    const walls = ['A', 'B', 'C', 'D'].map((id) => ({ id }))
    const vertices: [number, number][] = [[0, 0], [4000, 0], [4000, 3000], [0, 3000]]
    expect(['A', 'B', 'C', 'D'].map((id) => wallStartIsLeft({ walls, vertices }, id))).toEqual([
      true, true, false, false,
    ])
    expect(wallStartIsLeft({ walls }, 'C')).toBe(false)
  })

  it('maps start/end to left/right and back', () => {
    for (const startIsLeft of [true, false]) {
      for (const h of ['start', 'end'] as const) {
        expect(storeHingeToApi(apiHingeToStore(h, startIsLeft), startIsLeft)).toBe(h)
      }
    }
    expect(apiHingeToStore('start', true)).toBe('left')
    expect(apiHingeToStore('start', false)).toBe('right')
  })
})

describe('apiRoomGeometry carries door kind, hinge and swing', () => {
  it('gives the same physical door the same left/right whichever way the outline winds', () => {
    // Hinge at the physical corner (0,0): the start of w0 on the CCW outline,
    // the end of the same wall (c4) on the CW one.
    const ccw = apiGeometryToStoreGeometry(room(CCW, CCW_IDS, 'w0', { door_kind: 'hinged', hinge: 'start', swing: 'out' }))!
    const cw = apiGeometryToStoreGeometry(room(CW, CW_IDS, 'c4', { door_kind: 'hinged', hinge: 'end', swing: 'out' }))!
    const a = ccw.walls[0].elements[0]
    const b = cw.walls[4].elements[0]
    expect(a.hinge).toBe('left')
    expect(b.hinge).toBe(a.hinge)
    expect([a.doorKind, a.swing]).toEqual(['hinged', 'out'])
    expect([b.doorKind, b.swing]).toEqual(['hinged', 'out'])
  })

  it.each([
    ['CCW', CCW, CCW_IDS, 'w0'],
    ['CW', CW, CW_IDS, 'c4'],
  ] as const)('round-trips every kind and hinge unchanged on a %s outline', (_n, verts, ids, wall) => {
    for (const door_kind of ['opening', 'hinged', 'double_hinged', 'sliding', 'double_sliding']) {
      for (const hinge of ['start', 'end']) {
        for (const swing of ['in', 'out', 'both']) {
          const api = room(verts, ids, wall, { door_kind, hinge, swing })
          const back = storeGeometryToApiGeometry(apiGeometryToStoreGeometry(api)!)
          const el = back.walls[ids.indexOf(wall)].elements[0]
          expect([el.door_kind, el.hinge, el.swing]).toEqual([door_kind, hinge, swing])
        }
      }
    }
  })

  it('leaves an old door alone: no fields in, none out', () => {
    const api = room(CCW, CCW_IDS, 'w0', {})
    const store = apiGeometryToStoreGeometry(api)!
    const el = store.walls[0].elements[0]
    expect(el.doorKind).toBeUndefined()
    expect(el.hinge).toBeUndefined()
    expect(el.swing).toBeUndefined()
    const out = storeGeometryToApiGeometry(store).walls[0].elements[0]
    expect('door_kind' in out || 'hinge' in out || 'swing' in out).toBe(false)
  })

  it('ignores values it does not know', () => {
    const el = apiGeometryToStoreGeometry(
      room(CCW, CCW_IDS, 'w0', { door_kind: 'revolving', hinge: 'left', swing: 'up' }),
    )!.walls[0].elements[0]
    expect([el.doorKind, el.hinge, el.swing]).toEqual([undefined, undefined, undefined])
  })
})

describe('signedOpenAngle', () => {
  it('opens into the room by default and for both-ways doors, out for swing out', () => {
    expect(signedOpenAngle({ openAngle: 40 })).toBe(40)
    expect(signedOpenAngle({ openAngle: 40, swing: 'in' })).toBe(40)
    expect(signedOpenAngle({ openAngle: 40, swing: 'both' })).toBe(40)
    expect(signedOpenAngle({ openAngle: 40, swing: 'out' })).toBe(-40)
    // A neighbour's borrowed copy carries the angle turned round already.
    expect(signedOpenAngle({ openAngle: -40, swing: 'out' })).toBe(40)
  })
})
