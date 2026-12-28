import { fitRoomDistance } from '@/lib/orbitZoom'
import { CAMERA_FOV } from './constants'

type Point = [number, number, number]

/**
 * A diagonal overview must fit the nearest floor corner, even when room
 * height is small relative to its width. Keep the preset's pitch and yaw,
 * and slide the eye and pivot together along the horizontal diagonal.
 */
export function landscapeOverview(
  base: { position: Point; target: Point },
  W: number, D: number, H: number, viewportHeight: number,
) {
  const diagonal = Math.hypot(W, D)
  if (diagonal <= 0) return base
  const rise = base.position[1] - base.target[1]
  const run = Math.hypot(base.position[0] - base.target[0], base.position[2] - base.target[2])
  const radius = Math.hypot(run, rise)
  if (!radius) return base
  const sin = rise / radius, cos = run / radius
  // For any landscape aspect the vertical FOV sets OrbitZoomLimit.
  const distance = fitRoomDistance({ W, D, H }, CAMERA_FOV, 1) * 0.995
  const aim = H / 2
  // Leave space below the floor for the undo buttons, including their inset.
  const allowance = Math.min(0.18, 68 / Math.max(1, viewportHeight))
  const slope = (1 - 2 * allowance) * Math.tan(CAMERA_FOV * Math.PI / 360)
  // Solve (aim*cos + near*sin) / (distance + aim*sin - near*cos) = slope
  // for the corner's horizontal distance from the pivot. Keep the pivot
  // near centre in tall narrow rooms where no correction is needed.
  const near = (slope * (distance + aim * sin) - aim * cos) / (sin + slope * cos)
  const shift = Math.max(0, diagonal / 2 - near)
  const along = (offset: number, y: number): Point => [
    -W * offset / diagonal, y, -D * offset / diagonal,
  ]
  return { target: along(shift, aim), position: along(shift + distance * cos, aim + distance * sin) }
}
