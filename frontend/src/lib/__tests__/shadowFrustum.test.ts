/**
 * The shadow frustum, checked by the only question that matters: does every
 * corner of the room land inside it?
 *
 * A frustum that clips does not produce a missing shadow — it produces the
 * opposite, full sunlight on surfaces that stand under a ceiling, bounded by
 * the frustum's own straight edge. So each case here rebuilds the light's
 * basis independently and asserts containment, rather than pinning numbers.
 */
import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { fitShadowFrustum } from '../shadowFrustum'
import { sunPosition } from '../sunPosition'
import { SKY_SUN_DIRECTION } from '../skyPinnedSun'
import type { RoomGeometry } from '@/store/roomStore'

const W = 6
const H = 2.7
const D = 4

/** Every corner of the room, in the light's own view space. */
function cornersInLightSpace(position: [number, number, number], w = W, h = H, d = D) {
  const eye = new THREE.Vector3(...position)
  const fwd = eye.clone().negate().normalize()
  const up = Math.abs(fwd.y) > 0.999 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)
  const right = new THREE.Vector3().crossVectors(fwd, up).normalize()
  const trueUp = new THREE.Vector3().crossVectors(right, fwd).normalize()

  const out: { x: number; y: number; z: number }[] = []
  for (const sx of [-1, 1]) {
    for (const sy of [0, 1]) {
      for (const sz of [-1, 1]) {
        const c = new THREE.Vector3((sx * w) / 2, sy * h, (sz * d) / 2).sub(eye)
        out.push({ x: c.dot(right), y: c.dot(trueUp), z: c.dot(fwd) })
      }
    }
  }
  return out
}

/** Where the sun stands for the studio's own rig, at a given hour. */
function sunLightPosition(hour: number): [number, number, number] {
  const dist = Math.max(W, D, H) * 1.6 + 4
  const { direction } = sunPosition({ hour })
  return [direction[0] * dist, direction[1] * dist, direction[2] * dist]
}

describe('fitShadowFrustum', () => {
  it('contains the off-centre corner of the six-wall room at floor and ceiling level', () => {
    const geometry: RoomGeometry = {
      walls: [],
      vertices: [[0, 0], [11140, 0], [11140, 5110], [10860, 5150], [10860, 5550], [0, 5550]],
    }
    const w = 11.14, h = 4.46, d = 5.55
    const eye = new THREE.Vector3(...SKY_SUN_DIRECTION).multiplyScalar(w * 1.6 + 4)
    const pos = eye.toArray()
    const old = fitShadowFrustum(pos, w, h, d)
    const fitted = fitShadowFrustum(pos, w, h, d, geometry)
    const camera = new THREE.OrthographicCamera(-fitted.hw, fitted.hw, fitted.hh, -fitted.hh, fitted.near, fitted.far)
    camera.position.copy(eye)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()

    const vertices = geometry.vertices!
    const cx = vertices.reduce((sum, [x]) => sum + x, 0) / vertices.length
    const cz = vertices.reduce((sum, [, z]) => sum + z, 0) / vertices.length
    const corner = new THREE.Vector3(-cx / 1000, h, -cz / 1000)
    expect(-corner.clone().applyMatrix4(camera.matrixWorldInverse).z).toBeGreaterThan(old.far)
    for (const [x, z] of vertices) {
      for (const y of [0, h]) {
        const vertex = new THREE.Vector3((x - cx) / 1000, y, (z - cz) / 1000).project(camera)
        expect(Math.max(Math.abs(vertex.x), Math.abs(vertex.y), Math.abs(vertex.z))).toBeLessThan(1)
      }
    }
  })

  it('contains the whole room from straight overhead', () => {
    const pos: [number, number, number] = [0, 14, 0]
    const f = fitShadowFrustum(pos, W, H, D)
    for (const c of cornersInLightSpace(pos)) {
      expect(Math.abs(c.x)).toBeLessThanOrEqual(f.hw)
      expect(Math.abs(c.y)).toBeLessThanOrEqual(f.hh)
      expect(c.z).toBeGreaterThanOrEqual(f.near)
      expect(c.z).toBeLessThanOrEqual(f.far)
    }
  })

  it('contains the whole room at every hour of the day', () => {
    for (let hour = 0; hour < 24; hour += 0.25) {
      const pos = sunLightPosition(hour)
      const f = fitShadowFrustum(pos, W, H, D)
      for (const c of cornersInLightSpace(pos)) {
        expect(Math.abs(c.x), `hour ${hour} x`).toBeLessThanOrEqual(f.hw)
        expect(Math.abs(c.y), `hour ${hour} y`).toBeLessThanOrEqual(f.hh)
        expect(c.z, `hour ${hour} near`).toBeGreaterThanOrEqual(f.near)
        expect(c.z, `hour ${hour} far`).toBeLessThanOrEqual(f.far)
      }
    }
  })

  it('contains the room whatever its shape', () => {
    const rooms: [number, number, number][] = [
      [2, 2.4, 2],
      [12, 3.2, 3],
      [3, 4.5, 11],
    ]
    for (const [w, h, d] of rooms) {
      for (const hour of [7, 10, 13, 17]) {
        const dist = Math.max(w, d, h) * 1.6 + 4
        const { direction } = sunPosition({ hour })
        const pos: [number, number, number] = [
          direction[0] * dist, direction[1] * dist, direction[2] * dist,
        ]
        const f = fitShadowFrustum(pos, w, h, d)
        for (const c of cornersInLightSpace(pos, w, h, d)) {
          expect(Math.abs(c.x)).toBeLessThanOrEqual(f.hw)
          expect(Math.abs(c.y)).toBeLessThanOrEqual(f.hh)
          expect(c.z).toBeGreaterThanOrEqual(f.near)
          expect(c.z).toBeLessThanOrEqual(f.far)
        }
      }
    }
  })

  it('is what the old plan-sized box was not', () => {
    // The bug: bounds taken from the floor plan (±W/2+1.2 by ±D/2+1.2) read as
    // a snug fit and are in the wrong space entirely. With the sun low, the
    // room's silhouette from up there overflows them, and the overflow renders
    // as unshadowed sunlight. Morning, sun in the east and well down.
    const pos = sunLightPosition(8)
    const corners = cornersInLightSpace(pos)
    const oldHw = W / 2 + 1.2
    const oldHh = D / 2 + 1.2
    expect(corners.some((c) => Math.abs(c.x) > oldHw || Math.abs(c.y) > oldHh)).toBe(true)

    const f = fitShadowFrustum(pos, W, H, D)
    expect(corners.every((c) => Math.abs(c.x) <= f.hw && Math.abs(c.y) <= f.hh)).toBe(true)
  })

  it('keeps the near plane in front of the light', () => {
    // A low sun stands close to the room's own bounding sphere; a near plane
    // allowed to go negative clips nothing and burns depth precision.
    for (let hour = 5; hour < 20; hour += 0.5) {
      expect(fitShadowFrustum(sunLightPosition(hour), W, H, D).near).toBeGreaterThan(0)
    }
  })

  it('stays finite for a light hanging exactly overhead', () => {
    // The up vector is parallel to the view there; picking it naively yields a
    // zero-length cross product and NaN bounds.
    const f = fitShadowFrustum([0, 10, 0], W, H, D)
    for (const v of [f.hw, f.hh, f.near, f.far]) expect(Number.isFinite(v)).toBe(true)
    expect(f.hw).toBeGreaterThan(0)
    expect(f.hh).toBeGreaterThan(0)
  })

  it('includes a taller adjacent room beyond the initial light position without turning the sun', () => {
    const position = [0, 2, 4] as const
    const neighbour = { width: 4, depth: 4, height: 5, x: 3, z: 7 }
    const fit = fitShadowFrustum(position, W, H, D, undefined, [neighbour])
    const eye = new THREE.Vector3(...fit.lightPosition)
    expect(eye.clone().normalize().dot(new THREE.Vector3(...position).normalize())).toBeCloseTo(1)
    const camera = new THREE.OrthographicCamera(-fit.hw, fit.hw, fit.hh, -fit.hh, fit.near, fit.far)
    camera.position.copy(eye)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    for (const x of [1, 5]) {
      for (const y of [0, 5]) {
        for (const z of [5, 9]) {
          const corner = new THREE.Vector3(x, y, z).project(camera)
          expect(Math.max(Math.abs(corner.x), Math.abs(corner.y), Math.abs(corner.z))).toBeLessThan(1)
        }
      }
    }
  })

  it('does not waste texels — bounds stay close to the corners they contain', () => {
    // Containment alone is satisfiable by an enormous frustum, which would
    // trade a light leak for mush. The fit should be tight to the margin.
    const pos = sunLightPosition(10)
    const f = fitShadowFrustum(pos, W, H, D)
    const corners = cornersInLightSpace(pos)
    const maxX = Math.max(...corners.map((c) => Math.abs(c.x)))
    const maxY = Math.max(...corners.map((c) => Math.abs(c.y)))
    expect(f.hw - maxX).toBeCloseTo(0.6, 6)
    expect(f.hh - maxY).toBeCloseTo(0.6, 6)
  })
})
