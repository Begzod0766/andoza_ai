/**
 * The sun's envelope for a room drawn from a plan.
 *
 * Only rectangular rooms had one, so in every drawn room the sun fell through
 * all four walls at once and lit the floor as if the flat had no envelope.
 * What matters here is that the shell exists, that it reaches round the room,
 * and that it has holes exactly where the openings are — a shell with no holes
 * is a room with no daylight.
 */
import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildPolyShellGeometry, type PolyShellEdge, type ResolvedElMm } from '../shadowShell'

const H = 2.7

/** A 4 x 3 room, as four edges with their own frames. */
function room(elements: Partial<Record<number, PolyShellEdge['elements']>> = {}): PolyShellEdge[] {
  return [
    { length: 4, mx: 0, mz: -1.5, yaw: 0, faceDir: 1, elements: elements[0] ?? [] },
    { length: 3, mx: 2, mz: 0, yaw: -Math.PI / 2, faceDir: 1, elements: elements[1] ?? [] },
    { length: 4, mx: 0, mz: 1.5, yaw: Math.PI, faceDir: 1, elements: elements[2] ?? [] },
    { length: 3, mx: -2, mz: 0, yaw: Math.PI / 2, faceDir: 1, elements: elements[3] ?? [] },
  ]
}

const OUTLINE: [number, number][] = [[-2, -1.5], [2, -1.5], [2, 1.5], [-2, 1.5]]

const bounds = (geo: THREE.BufferGeometry) => {
  geo.computeBoundingBox()
  return geo.boundingBox!
}

const DOOR: ResolvedElMm = {
  type: 'eshik', position: 1000, width: 900, height: 2000, sill_height: 0,
}

function castsAcrossOpening(elements: ResolvedElMm[], x: number, y: number): boolean {
  const geometry = buildPolyShellGeometry(room({ 0: elements }), OUTLINE, H)!
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  const mesh = new THREE.Mesh(geometry, material)
  // Only the entry wall: a recessed leaf is deliberately absent, as in cutaway.
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, -1.75), new THREE.Vector3(0, 0, 1), 0, 0.3)
  const hit = ray.intersectObject(mesh).length > 0
  geometry.dispose()
  material.dispose()
  return hit
}

describe('buildPolyShellGeometry', () => {
  it('blocks light through a closed door and around its jamb without the visible leaf', () => {
    expect(castsAcrossOpening([DOOR], -0.55, 1)).toBe(true)
    expect(castsAcrossOpening([DOOR], -0.985, 1)).toBe(true)
    expect(castsAcrossOpening([{ ...DOOR, doorKind: 'double_hinged', openAngle: 0 }], -0.55, 1)).toBe(true)
    expect(castsAcrossOpening([{ ...DOOR, doorKind: 'sliding', openAngle: 0 }], -0.55, 1)).toBe(true)
  })

  it('leaves an open door, a bare doorway and a window clear', () => {
    expect(castsAcrossOpening([{ ...DOOR, openAngle: 25 }], -0.55, 1)).toBe(false)
    expect(castsAcrossOpening([{ ...DOOR, doorKind: 'double_sliding', openAngle: -25 }], -0.55, 1)).toBe(false)
    expect(castsAcrossOpening([{ ...DOOR, doorKind: 'opening' }], -0.55, 1)).toBe(false)
    expect(castsAcrossOpening([{ ...DOOR, type: 'deraza', sill_height: 900, height: 1000 }], -0.55, 1.4)).toBe(false)
  })

  it('lets light through a high window above a door and keeps the wall strip between them', () => {
    const window: ResolvedElMm = { type: 'deraza', position: 700, width: 800, sill_height: 2200, height: 400 }
    const open = [window, { ...DOOR, openAngle: 90 }]
    expect(castsAcrossOpening(open, -0.75, 1)).toBe(false)
    expect(castsAcrossOpening(open, -0.75, 2.4)).toBe(false)
    expect(castsAcrossOpening(open, -0.75, 2.1)).toBe(true)
    expect(castsAcrossOpening([window, DOOR], -0.75, 1)).toBe(true)
  })

  it('builds an envelope that reaches round the whole room', () => {
    const geo = buildPolyShellGeometry(room(), OUTLINE, H)!
    expect(geo).toBeTruthy()
    const b = bounds(geo)
    // Past every wall line, on all four sides.
    expect(b.min.x).toBeLessThanOrEqual(-2)
    expect(b.max.x).toBeGreaterThanOrEqual(2)
    expect(b.min.z).toBeLessThanOrEqual(-1.5)
    expect(b.max.z).toBeGreaterThanOrEqual(1.5)
  })

  it('roofs the room, or the sun comes straight down into it', () => {
    const b = bounds(buildPolyShellGeometry(room(), OUTLINE, H)!)
    expect(b.max.y).toBeGreaterThan(H)
  })

  it('leaves a hole where a window is', () => {
    const solid = buildPolyShellGeometry(room(), OUTLINE, H)!
    const holed = buildPolyShellGeometry(
      room({ 0: [{ position: 1000, width: 1200, height: 1400, sill_height: 900 }] }),
      OUTLINE, H,
    )!
    // A wall with an opening is built from more, smaller pieces — pier,
    // lintel, spandrel — but covers less of the wall than the whole slab did.
    expect(holed.getAttribute('position').count).toBeGreaterThan(
      solid.getAttribute('position').count,
    )
  })

  it('still closes the wall a door is in, above and beside it', () => {
    const geo = buildPolyShellGeometry(
      room({ 0: [{ position: 1000, width: 900, height: 2100, sill_height: 0 }] }),
      OUTLINE, H,
    )!
    // The lintel over the door still has to stop the sun.
    expect(bounds(geo).max.y).toBeGreaterThan(H)
    expect(geo.getAttribute('position').count).toBeGreaterThan(100)
  })

  it('has nothing to build without edges', () => {
    expect(buildPolyShellGeometry([], [], H)).toBeNull()
  })

  it('works for a room that is not a rectangle', () => {
    // An L: the whole point of the drawn-room shell.
    const ell: PolyShellEdge[] = [
      { length: 4, mx: 0, mz: -1.5, yaw: 0, faceDir: 1, elements: [] },
      { length: 1.5, mx: 2, mz: -0.75, yaw: -Math.PI / 2, faceDir: 1, elements: [] },
      { length: 2, mx: 1, mz: 0, yaw: Math.PI, faceDir: 1, elements: [] },
      { length: 1.5, mx: 0, mz: 0.75, yaw: -Math.PI / 2, faceDir: 1, elements: [] },
      { length: 2, mx: -1, mz: 1.5, yaw: Math.PI, faceDir: 1, elements: [] },
      { length: 3, mx: -2, mz: 0, yaw: Math.PI / 2, faceDir: 1, elements: [] },
    ]
    const geo = buildPolyShellGeometry(ell, [[-2, -1.5], [2, -1.5], [2, 0], [0, 0], [0, 1.5], [-2, 1.5]], H)
    expect(geo).toBeTruthy()
    expect(bounds(geo!).max.y).toBeGreaterThan(H)
  })
})
