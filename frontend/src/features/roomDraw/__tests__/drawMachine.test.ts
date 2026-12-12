/**
 * The room drawing's acceptance tests at the model level: the interaction
 * reducer driven like a finger would drive it (down → jittery moves → up),
 * plus the geometry it hands to the 3D room and the estimate.
 */
import { describe, expect, it } from 'vitest'
import { drawReducer, initialDrawState, type DrawAction, type DrawState, type Tolerance } from '../machine'
import { areaMm2, labelPoint, perimeterMm, selfIntersects, setWallLength, toRoomPayload, wallsOf, type Pt } from '../geometry'
import { formatLength, layoutLabels, parseLengthInput, rectsOverlap, snapWallEnd } from '../dimensions'
import { fitTo, initialViewport, resize, toScreen, toWorld, zoomAt } from '../viewport'
import { planPolygon } from '@/lib/planPolygon'
import { computeFloorArea } from '@/store/utils/geometryHelpers'

// 80 px per metre — a phone-sized canvas showing ~5 m across.
const SCALE = 0.08
const tol: Tolerance = { slopMm: 10 / SCALE, grabMm: 24 / SCALE, closeMm: 28 / SCALE, alignMm: 12 / SCALE, stepMm: 50, holdMm: 2 / SCALE }

const run = (s: DrawState, ...actions: DrawAction[]) => actions.reduce(drawReducer, s)

/** Deterministic "hand tremor": ±amp mm wobble, repeatable across runs. */
function jitter(i: number, amp: number): Pt {
  return { x: Math.sin(i * 12.9898) * amp, z: Math.cos(i * 78.233) * amp }
}

/**
 * A finger drag from `from` to `to`: `steps` wobbly moves on the way (±amp mm,
 * up to ~5 px here), then the finger settles on the target with a ±1.5 px
 * tremor and lifts off with a roll of a few px.
 */
function drag(s: DrawState, from: Pt, to: Pt, steps = 20, amp = 60): DrawState {
  s = drawReducer(s, { type: 'down', p: from, tol })
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const j = jitter(i, amp)
    s = drawReducer(s, { type: 'move', p: { x: from.x + (to.x - from.x) * t + j.x, z: from.z + (to.z - from.z) * t + j.z }, tol })
  }
  // The finger settles, still shaking a little, then lifts.
  for (let i = 0; i < 8; i++) {
    const j = jitter(100 + i, 18)
    s = drawReducer(s, { type: 'move', p: { x: to.x + j.x, z: to.z + j.z }, tol })
  }
  const j = jitter(200, amp)
  return drawReducer(s, { type: 'up', p: { x: to.x + j.x, z: to.z + j.z }, tol })
}

const lengths = (s: DrawState) => wallsOf(s.outline).map((w) => Math.round(w.length))

describe('room drawing — acceptance', () => {
  it('TEST 1: a 4 m vertical wall drawn with a shaky hand is one straight 4.00 m wall', () => {
    const s = drag(initialDrawState, { x: 0, z: 0 }, { x: 0, z: 4000 })
    expect(s.outline.vertices).toHaveLength(2)
    const [w] = wallsOf(s.outline)
    expect(w.length).toBe(4000)
    expect(w.startPoint.x).toBe(w.endPoint.x) // exactly vertical
    expect(s.phase).toBe('wall_completed')
    expect(formatLength(w.length)).toBe('4.00 m')
  })

  it('TEST 2: a 5 m horizontal wall from the end of the first leaves the first unchanged', () => {
    let s = drag(initialDrawState, { x: 0, z: 0 }, { x: 0, z: 4000 })
    const first = wallsOf(s.outline)[0]
    // The second press can start anywhere — the wall always grows from the last corner.
    s = drag(s, { x: 30, z: 4020 }, { x: 5000, z: 4000 })
    const walls = wallsOf(s.outline)
    expect(walls).toHaveLength(2)
    expect(walls[0]).toEqual(first)
    expect(walls[1].length).toBe(5000)
    expect(walls[1].startPoint.z).toBe(walls[1].endPoint.z) // exactly horizontal
  })

  it('TEST 3: the live wall updates on every move while drawing', () => {
    let s = run(initialDrawState, { type: 'down', p: { x: 0, z: 0 }, tol })
    const seen: number[] = []
    for (let z = 500; z <= 3000; z += 500) {
      s = drawReducer(s, { type: 'move', p: { x: 0, z }, tol })
      expect(s.phase).toBe('drawing_wall')
      seen.push(s.draft!.end.z)
    }
    expect(seen).toEqual([500, 1000, 1500, 2000, 2500, 3000])
  })

  it('TEST 4: typing 4.00 m makes the wall exactly 4.00 m', () => {
    let s = drag(initialDrawState, { x: 0, z: 0 }, { x: 0, z: 3700 })
    expect(lengths(s)).toEqual([3700])
    const mm = parseLengthInput('4.00')!
    s = drawReducer(s, { type: 'setLength', index: 0, mm })
    expect(wallsOf(s.outline)[0].length).toBe(4000)
    expect(parseLengthInput('4,00')).toBe(4000)
    expect(parseLengthInput('4 m')).toBe(4000)
    expect(parseLengthInput('abc')).toBeNull()
  })

  it('TEST 5: a 4-wall room — the last wall snaps onto the first corner and closes', () => {
    let s = drag(initialDrawState, { x: 0, z: 0 }, { x: 0, z: 4000 })
    s = drag(s, { x: 0, z: 4000 }, { x: 5000, z: 4000 })
    s = drag(s, { x: 5000, z: 4000 }, { x: 5000, z: 0 })
    // Release a couple of centimetres short of the start: it still closes on it.
    s = drag(s, { x: 5000, z: 0 }, { x: 180, z: 90 })
    expect(s.phase).toBe('room_completed')
    expect(s.outline.closed).toBe(true)
    expect(s.outline.vertices).toHaveLength(4)
    expect(lengths(s)).toEqual([4000, 5000, 4000, 5000])
    expect(areaMm2(s.outline.vertices)).toBe(20_000_000)
    expect(s.events).toContain('close')
  })

  it('TEST 6: an L-shaped room keeps its six walls and its notch', () => {
    const corners: Pt[] = [
      { x: 0, z: 0 }, { x: 6000, z: 0 }, { x: 6000, z: 2500 },
      { x: 3000, z: 2500 }, { x: 3000, z: 5000 }, { x: 0, z: 5000 },
    ]
    let s = initialDrawState
    for (let i = 1; i < corners.length; i++) s = drag(s, corners[i - 1], corners[i])
    s = drag(s, corners[5], { x: 100, z: 120 })
    expect(s.phase).toBe('room_completed')
    expect(s.outline.vertices).toEqual(corners)
    expect(lengths(s)).toEqual([6000, 2500, 3000, 2500, 3000, 5000])
    expect(areaMm2(s.outline.vertices)).toBe(6000 * 2500 + 3000 * 2500)
    expect(selfIntersects(s.outline)).toBe(false)
  })

  it('TEST 7: Undo takes the latest wall, Redo restores it, measurements intact', () => {
    let s = drag(initialDrawState, { x: 0, z: 0 }, { x: 0, z: 4000 })
    s = drag(s, { x: 0, z: 4000 }, { x: 5000, z: 4000 })
    s = drag(s, { x: 5000, z: 4000 }, { x: 5000, z: 0 })
    expect(lengths(s)).toEqual([4000, 5000, 4000])
    s = drawReducer(s, { type: 'undo' })
    expect(lengths(s)).toEqual([4000, 5000])
    s = drawReducer(s, { type: 'undo' })
    expect(lengths(s)).toEqual([4000])
    s = drawReducer(s, { type: 'redo' })
    expect(lengths(s)).toEqual([4000, 5000])
    s = drawReducer(s, { type: 'redo' })
    expect(lengths(s)).toEqual([4000, 5000, 4000])
    // Close, undo the close, redo it.
    s = drawReducer(s, { type: 'close' })
    expect(s.phase).toBe('room_completed')
    s = drawReducer(s, { type: 'undo' })
    expect(s.phase).toBe('wall_completed')
    s = drawReducer(s, { type: 'redo' })
    expect(lengths(s)).toEqual([4000, 5000, 4000, 5000])
    // Undo of the very first wall clears the canvas — no lone corner left.
    let t = drag(initialDrawState, { x: 0, z: 0 }, { x: 0, z: 4000 })
    t = drawReducer(t, { type: 'undo' })
    expect(t.phase).toBe('idle')
    t = drawReducer(t, { type: 'redo' })
    expect(lengths(t)).toEqual([4000])
    // A new wall after an undo drops the redo branch.
    s = drawReducer(s, { type: 'undo' })
    s = drawReducer(s, { type: 'undo' })
    s = drag(s, { x: 5000, z: 4000 }, { x: 5000, z: 1000 })
    expect(s.future).toHaveLength(0)
  })

  it('TEST 8: finger noise never adds a corner', () => {
    // A tap, a wobble on the spot, and a pinch that starts as a single touch.
    let s = drag(initialDrawState, { x: 0, z: 0 }, { x: 0, z: 4000 })
    // A tap right on the last corner (finger tremor of ±6 px): nothing.
    s = drag(s, { x: 0, z: 4000 }, { x: 40, z: 4030 }, 10, 40)
    expect(s.outline.vertices).toHaveLength(2)
    // A drag that comes back to where it started: nothing.
    s = drawReducer(s, { type: 'down', p: { x: 0, z: 4000 }, tol })
    s = drawReducer(s, { type: 'move', p: { x: 900, z: 4000 }, tol })
    s = drawReducer(s, { type: 'up', p: { x: 30, z: 4010 }, tol })
    expect(s.outline.vertices).toHaveLength(2)
    // A second finger (pinch) cancels the wall in progress.
    s = drawReducer(s, { type: 'down', p: { x: 0, z: 4000 }, tol })
    s = drawReducer(s, { type: 'move', p: { x: 2000, z: 4000 }, tol })
    s = drawReducer(s, { type: 'cancel' })
    expect(s.outline.vertices).toHaveLength(2)
    expect(s.draft).toBeNull()
    // A first touch that turns into a pinch leaves no stray first corner.
    let t = drawReducer(initialDrawState, { type: 'down', p: { x: 0, z: 0 }, tol })
    t = drawReducer(t, { type: 'cancel' })
    expect(t.phase).toBe('idle')
    expect(t.outline.vertices).toHaveLength(0)
  })

  it('TEST 9: the finished room gives the right area, dimensions and 3D/estimate geometry', () => {
    let s = drag(initialDrawState, { x: 0, z: 0 }, { x: 0, z: 4000 })
    s = drag(s, { x: 0, z: 4000 }, { x: 5000, z: 4000 })
    s = drag(s, { x: 5000, z: 4000 }, { x: 5000, z: 0 })
    s = drag(s, { x: 5000, z: 0 }, { x: 0, z: 0 })
    expect(s.phase).toBe('room_completed')
    expect(perimeterMm(s.outline)).toBe(18000)
    const payload = toRoomPayload(s.outline, 2.7)
    const g = payload.geometry!
    expect(g.walls.map((w) => w.id)).toEqual(['W1', 'W2', 'W3', 'W4'])
    expect(g.walls.map((w) => w.length).sort()).toEqual([4, 4, 5, 5])
    // Counter-clockwise, as RoomGeometry.vertices requires.
    const v = g.vertices!
    let tr = 0
    for (let i = 0; i < v.length; i++) tr += (v[(i + 1) % v.length][0] - v[i][0]) * (v[(i + 1) % v.length][1] + v[i][1])
    expect(tr).toBeGreaterThan(0)
    // The store's mm geometry (what loadRoom builds) drives the 2D plan / 3D shell and the estimate.
    const geometry = {
      walls: g.walls.map((w) => ({ id: w.id, length: w.length * 1000, elements: [] })),
      vertices: v.map(([x, z]) => [x * 1000, z * 1000] as [number, number]),
    }
    const plan = planPolygon(geometry)!
    expect(plan.edges).toHaveLength(4)
    expect(Math.round(plan.W)).toBe(5000)
    expect(Math.round(plan.D)).toBe(4000)
    expect(Math.round(plan.perimeter)).toBe(18000)
    expect(computeFloorArea(geometry)).toBe(20_000_000) // mm², the estimate's floor
  })
})

describe('room drawing — editing and invariants', () => {
  const rect = () => {
    let s = drag(initialDrawState, { x: 0, z: 0 }, { x: 0, z: 4000 })
    s = drag(s, { x: 0, z: 4000 }, { x: 5000, z: 4000 })
    s = drag(s, { x: 5000, z: 4000 }, { x: 5000, z: 0 })
    return drag(s, { x: 5000, z: 0 }, { x: 0, z: 0 })
  }

  it('editing a completed room wall keeps it a rectangle', () => {
    let s = rect()
    s = drawReducer(s, { type: 'setLength', index: 1, mm: 6000 })
    expect(lengths(s)).toEqual([4000, 6000, 4000, 6000])
    expect(areaMm2(s.outline.vertices)).toBe(24_000_000)
  })

  it('a completed room corner can be dragged; a crossing drag is refused', () => {
    let s = rect()
    s = drawReducer(s, { type: 'down', p: { x: 5000, z: 4000 }, tol })
    s = drawReducer(s, { type: 'move', p: { x: 6000, z: 4000 }, tol })
    s = drawReducer(s, { type: 'up', p: { x: 6000, z: 4000 }, tol })
    expect(s.outline.vertices[2]).toEqual({ x: 6000, z: 4000 })
    s = drawReducer(s, { type: 'undo' })
    expect(s.outline.vertices[2]).toEqual({ x: 5000, z: 4000 })
    // Pull corner 2 across the far wall: the outline would cross itself.
    s = drawReducer(s, { type: 'down', p: { x: 5000, z: 4000 }, tol })
    s = drawReducer(s, { type: 'move', p: { x: -1000, z: 2000 }, tol })
    expect(selfIntersects(s.outline)).toBe(false)
    expect(s.events).toContain('reject')
  })

  it('a wall that would cross an earlier one is refused', () => {
    let s = drag(initialDrawState, { x: 0, z: 0 }, { x: 4000, z: 0 })
    s = drag(s, { x: 4000, z: 0 }, { x: 4000, z: 3000 })
    s = drag(s, { x: 4000, z: 3000 }, { x: 2000, z: 3000 })
    const before = s.outline
    s = drag(s, { x: 2000, z: 3000 }, { x: 2000, z: -2000 }, 20, 0)
    expect(s.outline).toBe(before)
    expect(s.events).toContain('reject')
  })

  it('Delete clears, and Undo brings the drawing back', () => {
    let s = rect()
    s = drawReducer(s, { type: 'clear' })
    expect(s.phase).toBe('idle')
    s = drawReducer(s, { type: 'undo' })
    expect(lengths(s)).toEqual([4000, 5000, 4000, 5000])
  })

  it('open-chain length edit moves only later corners', () => {
    const o = { vertices: [{ x: 0, z: 0 }, { x: 0, z: 4000 }, { x: 5000, z: 4000 }], closed: false }
    const next = setWallLength(o, 0, 3000)!
    expect(wallsOf(next).map((w) => w.length)).toEqual([3000, 5000])
    expect(next.vertices[0]).toEqual({ x: 0, z: 0 })
  })

  it('axis snap reports which axis it locked, and closing beats it', () => {
    const ctx = { closeTarget: { x: 0, z: 0 }, closeMm: 300, alignMm: 150 }
    expect(snapWallEnd({ x: 0, z: 4000 }, { x: 4980, z: 4300 }, ctx)).toMatchObject({ axis: 'h', point: { x: 5000, z: 4000 } })
    expect(snapWallEnd({ x: 5000, z: 0 }, { x: 200, z: 100 }, ctx).closing).toBe(true)
  })
})

describe('room drawing — viewport keeps real dimensions', () => {
  it('zoom and resize change pixels, never millimetres', () => {
    let vp = initialViewport(375, 500)
    const p = { x: 4000, z: 2500 }
    const s1 = toScreen(vp, p)
    vp = zoomAt(vp, 2, s1.x, s1.y)
    expect(toScreen(vp, p).x).toBeCloseTo(s1.x, 6) // point under the fingers stays put
    const w = toWorld(vp, 100, 100)
    expect(toScreen(vp, w).x).toBeCloseTo(100, 6)
    const scale = vp.scale
    vp = resize(vp, 1280, 800)
    expect(vp.scale).toBe(scale)
    vp = fitTo(vp, [{ x: 0, z: 0 }, { x: 5000, z: 4000 }])
    expect(vp.cx).toBe(2500)
  })
})

describe('room drawing — labels', () => {
  it("the area label of an L sits inside the room, clear of the inner corner", () => {
    const L: Pt[] = [{ x: 0, z: 0 }, { x: 6000, z: 0 }, { x: 6000, z: 2500 }, { x: 3000, z: 2500 }, { x: 3000, z: 5000 }, { x: 0, z: 5000 }]
    const p = labelPoint(L)
    const inTop = p.z > 0 && p.z < 2500 && p.x > 0 && p.x < 6000
    const inLeg = p.x > 0 && p.x < 3000 && p.z > 0 && p.z < 5000
    expect(inTop || inLeg).toBe(true)
    expect(Math.hypot(p.x - 3000, p.z - 2500)).toBeGreaterThan(800)
  })

  it('labels on short crowded walls do not overlap each other', () => {
    const reqs = Array.from({ length: 6 }, (_, i) => ({
      id: String(i), cx: 100 + i * 12, cy: 100, w: 56, h: 22, nx: 0, ny: -1, ux: 1, uy: 0,
    }))
    const placed = layoutLabels(reqs)
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        if (rectsOverlap(placed[i], placed[j], 0)) {
          // Only allowed when every candidate collided — not the case for 6 labels.
          throw new Error(`labels ${i} and ${j} overlap`)
        }
      }
    }
  })
})
