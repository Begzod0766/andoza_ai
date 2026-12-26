/**
 * An orthographic shadow camera that actually contains the room.
 *
 * A directional light's `shadow.camera` bounds are in the LIGHT's view space,
 * not the world's — which is why a box sized from the floor plan looks correct
 * and silently isn't. It matches only for a sun straight overhead. As the sun
 * drops toward the horizon the room's silhouette from up there grows tall and
 * slides sideways, and anything that falls outside the frustum is sampled as
 * having no occluder in front of it at all. The symptom is not a missing
 * shadow, it is the opposite: a hard-edged wedge of full sunlight lying across
 * walls that sit under a closed ceiling, with the frustum's straight edge for
 * a boundary.
 *
 * Project the floor and ceiling vertices onto the light's own axes.
 */
import * as THREE from 'three'
import type { RoomGeometry } from '@/store/roomStore'
import { rendersAsAbcdRectangle } from './borrowedOpenings'
import { polygonCentre } from './resizePolygon'

export interface ShadowFrustum {
  /** Half-width, for camera left/right. */
  hw: number
  /** Half-height, for camera top/bottom. */
  hh: number
  near: number
  far: number
  lightPosition: [number, number, number]
}

export interface ShadowRoomBounds {
  width: number
  depth: number
  height: number
  geometry?: RoomGeometry
  x: number
  z: number
}

/** Slack around the room, in metres — covers the corner posts and wall rims
 *  that sit just outside the interior box, plus a texel of safety. */
const MARGIN = 0.6

/**
 * @param position where the light stands. It is assumed to look at the origin,
 *        which is what a `directionalLight` with an untouched `target` does.
 * @param width/height/depth the interior dimensions for a legacy rectangle.
 * @param geometry polygon vertices in plan millimetres. The 3D shell uses
 *        their mean as its origin, which need not be the bounding-box centre.
 */
export function fitShadowFrustum(
  position: readonly [number, number, number],
  width: number,
  height: number,
  depth: number,
  geometry?: RoomGeometry,
  neighbours: readonly ShadowRoomBounds[] = [],
  offset: Readonly<{ x: number; z: number }> = { x: 0, z: 0 },
): ShadowFrustum {
  const eye = new THREE.Vector3(position[0], position[1], position[2])
  const fwd = eye.clone().negate().normalize()
  // Match the shadow camera's lookAt, including its handling of a vertical sun.
  const axes = new THREE.Matrix4().lookAt(eye, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))
  const right = new THREE.Vector3().setFromMatrixColumn(axes, 0)
  const trueUp = new THREE.Vector3().setFromMatrixColumn(axes, 1)

  let hw = 0
  let hh = 0
  let near = Infinity
  let far = -Infinity
  const corner = new THREE.Vector3()
  for (const room of [{ width, height, depth, geometry, ...offset }, ...neighbours]) {
    const halfW = room.width / 2
    const halfD = room.depth / 2
    let outline: [number, number][] = [[-halfW, -halfD], [halfW, -halfD], [halfW, halfD], [-halfW, halfD]]
    const plan = room.geometry
    if (plan?.vertices && plan.vertices.length >= 3 && !rendersAsAbcdRectangle(plan)) {
      const centre = polygonCentre(plan)
      outline = plan.vertices.map(([x, z]) => [(x - centre.x) / 1000, (z - centre.z) / 1000])
    }
    for (const [x, z] of outline) {
      for (const y of [0, room.height]) {
        corner.set(x + room.x, y, z + room.z).sub(eye)
        hw = Math.max(hw, Math.abs(corner.dot(right)))
        hh = Math.max(hh, Math.abs(corner.dot(trueUp)))
        const along = corner.dot(fwd)
        near = Math.min(near, along)
        far = Math.max(far, along)
      }
    }
  }

  // An upstream neighbour can be behind the original light position.
  // Move the light along its own axis so the direction stays the same.
  const setback = Math.max(0, MARGIN + 0.1 - near)

  return {
    hw: hw + MARGIN,
    hh: hh + MARGIN,
    // A near plane behind the light clips nothing and only wastes depth
    // precision; 0.1 is as close as it ever needs to come.
    near: Math.max(0.1, near + setback - MARGIN),
    far: far + setback + MARGIN,
    lightPosition: eye.addScaledVector(fwd, -setback).toArray(),
  }
}
