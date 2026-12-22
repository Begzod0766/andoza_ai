import * as THREE from 'three'
import { roomBoundsFromGeometry, planToWorld, type RoomBounds } from './furnitureBounds'
import { cameraFootprints, cameraSpotPlan, sightline, walkStep, type FloorFootprint } from './roomCentre'
import { PANO_EYE_HEIGHT, panoramaSeamYaw } from './panorama360'
import { placedFurnitureBoxes } from '@/features/studio/nextFurnitureSpot'
import { useRoomStore } from '@/store/roomStore'

export function roomWalk() {
  const state = useRoomStore.getState()
  const room = roomBoundsFromGeometry(state.geometry)
  const boxes = placedFurnitureBoxes(state)
  const pieces = cameraFootprints(boxes, room)
  const eye = planToWorld(cameraSpotPlan(room, pieces), room)
  const seam = panoramaSeamYaw(eye, boxes.filter(b => b.role !== 'rug').map(b => ({ ...b, x:b.x/1000, z:b.y/1000 })))
  return projectRoom(room, pieces, state.ceilingHeight / 1000, seam)
}

// A single panorama has no depth channel. Project its actual pixels onto
// the room envelope. Keep the eye near capture to limit disocclusion errors.
// Plan units are mm. The panorama's centre is opposite the seam.
export function projectRoom(room: RoomBounds, pieces: FloorFootprint[], height: number, seam: number) {
  const origin = cameraSpotPlan(room, pieces)
  let eye = origin
  const outline: [number, number][] = room.outline?.length ? room.outline :
    [[0, 0], [room.W, 0], [room.W, room.D], [0, room.D]]
  const c = Math.cos(seam), s = Math.sin(seam)
  const mesh = new THREE.SphereGeometry(1, 192, 96)
  mesh.scale(-1, 1, 1)
  mesh.rotateY(-Math.PI / 2)
  const positions = mesh.getAttribute('position')
  const dir = new THREE.Vector3()
  for (let i = 0; i < positions.count; i++) {
    dir.fromBufferAttribute(positions, i)
    const wall = sightline(origin, { x: -c*dir.x + s*dir.z, z: -s*dir.x - c*dir.z }, outline) / 1000
    const plane = dir.y > 0 ? Math.max(.25, height - PANO_EYE_HEIGHT) / dir.y :
      dir.y < 0 ? -PANO_EYE_HEIGHT / dir.y : Infinity
    const depth = Math.min(wall || Infinity, plane, 100)
    positions.setXYZ(i, dir.x * depth, dir.y * depth, dir.z * depth)
  }
  mesh.computeBoundingSphere()
  return {
    mesh,
    // Keep each virtual camera inside the first visible wall, even on L-shaped plans.
    corners: [[0, 0], [room.W, 0], [room.W, room.D], [0, room.D]].map(([x, z]) => {
      const dx = x - origin.x, dz = z - origin.z
      const inset = .78 * Math.min(1, sightline(origin, { x: dx, z: dz }, outline)) / 1000
      const position = new THREE.Vector3(
        (-c*dx - s*dz) * inset, Math.max(.1, height - PANO_EYE_HEIGHT - .24), (s*dx - c*dz) * inset,
      )
      const distance = Math.hypot(position.x, position.z)
      return {
        position, mesh, yaw: Math.atan2(position.x, position.z),
        pitch: -Math.atan2(position.y + PANO_EYE_HEIGHT * .55, distance), fov: 68,
      }
    }),
    step(yaw: number, direction: number) {
      const next = walkStep(room, pieces, eye, yaw + Math.PI - seam, direction)
      if (Math.hypot(next.x - origin.x, next.z - origin.z) <= 660) eye = next
      const x = (eye.x - origin.x) / 1000, z = (eye.z - origin.z) / 1000
      return new THREE.Vector3(-c*x - s*z, 0, s*x - c*z)
    },
    reset() { eye = origin },
  }
}
