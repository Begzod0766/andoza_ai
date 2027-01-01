import { fitRoomDistance } from '@/lib/orbitZoom'
import { BASE_DEPTH_M, CAMERA_FOV, CUT_EDGE_M } from './constants'
import { getCamera } from './helpers'
import { PHONE_ZOOM, PHONE_SHIFT } from './PhoneFraming'

type Point = [number, number, number]

/**
 * Fit the actual cutaway, rather than using the room's bounding sphere for
 * the opening shot. Computed only on a framing request, never during orbit.
 * The shared viewer looks in from the opposite corner and has its own lens.
 */
export function overviewFraming(
  W: number, D: number, H: number, aspect: number, viewportHeight: number,
  view: 'studio' | 'shared' = 'studio',
) {
  const base = getCamera('corner', W, D, H)
  if (!(W > 0 && D > 0 && H > 0 && aspect > 0 && viewportHeight > 0)) return base
  const shared = view === 'shared'
  const diagonal = Math.hypot(W, D)
  const dx = W / diagonal, dz = D / diagonal
  const rise = base.position[1] - base.target[1]
  const run = Math.hypot(base.position[0] - base.target[0], base.position[2] - base.target[2])
  const pitch = Math.atan(shared ? 0.85 : rise / run)
  const sin = Math.sin(pitch), cos = Math.cos(pitch)

  // PhoneFraming applies a view offset and a zoom to portrait studio cameras.
  // Solve with those in place, reserving the undo row or the viewer's credit.
  const phone = !shared && aspect < 1
  const fov = shared ? 45 : CAMERA_FOV
  const tan = Math.tan(fov * Math.PI / 360) / (phone ? PHONE_ZOOM : 1)
  const offset = phone ? PHONE_SHIFT * PHONE_ZOOM : 0
  const side = tan * aspect * 0.92
  const top = tan * (1 + 2 * offset - 2 * Math.min(0.18, (shared ? 68 : 42) / viewportHeight))
  const bottom = tan * (1 - 2 * offset - 2 * Math.min(0.19, (shared ? 56 : 68) / viewportHeight))

  // Each corner contributes a linear constraint on the camera distance d.
  // E.g. right - shiftX <= (d - towardsEye) * side. Combining each pair of
  // opposite limits gives the closest fit without an iterative search.
  let left = 0, right = 0, above = 0, below = 0
  const halfW = W / 2 + CUT_EDGE_M, halfD = D / 2 + CUT_EDGE_M
  for (const x of [-halfW, halfW]) for (const z of [-halfD, halfD]) {
    for (const y of [-H / 2 - BASE_DEPTH_M, H / 2 + CUT_EDGE_M]) {
      if (x < 0 && z < 0 && y > 0) continue // the two near walls are cut away
      const forward = x * dx + z * dz
      const across = z * dx - x * dz
      const up = forward * sin + y * cos
      const towardsEye = y * sin - forward * cos
      left = Math.max(left, -across + towardsEye * side)
      right = Math.max(right, across + towardsEye * side)
      above = Math.max(above, up + towardsEye * top)
      below = Math.max(below, -up + towardsEye * bottom)
    }
  }
  const limit = fitRoomDistance({ W, D, H }, fov, aspect)
  // Aim for a 20% dolly in. Keep the pivot close to centre where possible.
  const distance = Math.max(0.80 * limit, (left + right) / (2 * side), (above + below) / (top + bottom))
  const shiftX = Math.max(right - distance * side, Math.min(0, distance * side - left))
  const shiftY = Math.max(above - distance * top, Math.min(0, distance * bottom - below))
  // Stay behind both near walls and above the ceiling in very tall rooms.
  const eye = Math.max(distance, (H / 2 + CUT_EDGE_M - shiftY * cos) / sin,
    (shiftY * sin + Math.max((halfW - shiftX * dz) / dx, (halfD + shiftX * dx) / dz)) / cos)
  // Sliding the pivot along the sightline keeps the projected image fixed.
  // Keep it above the floor and within OrbitControls' zoom-out limit so the
  // animator can actually reach its destination on a narrow phone.
  const pivot = Math.max(0, eye - 0.995 * limit, (-H * 0.28 - shiftY * cos) / sin)
  const point = (along: number): Point => {
    const horizontal = shiftY * sin - along * cos
    const sign = shared ? -1 : 1
    return [
      sign * (horizontal * dx - shiftX * dz),
      H / 2 + shiftY * cos + along * sin,
      sign * (horizontal * dz + shiftX * dx),
    ]
  }
  return { position: point(eye), target: point(pivot) }
}
