import type { PlacedLight } from '@/store/types'
import type { LightType } from './lightCatalog'

type XYZ = [number, number, number]

/** Local to the fixture. Yaw is applied by the parent in the scene.
 * A head turns around +X, so local down rotates towards -Z. */
export function beamGeometry(light: PlacedLight, t: LightType) {
  const tilt = t.aimable ? (light.tiltRad ?? 0) : 0
  const direction: XYZ = [0, -Math.cos(tilt), -Math.sin(tilt)]
  const { w, h, d } = t.sizeM
  let pivotY = 0
  let faceDepth = h + 0.001
  let xs = [0]
  switch (t.id) {
    case 'downlight':
      faceDepth = 0.026
      break
    case 'spotlight':
    case 'ies':
      pivotY = -0.05
      // The cylinder centre is h/2 - 20 mm below its pivot, half-height 0.4h.
      faceDepth = h * 0.9 - 0.02 + 0.001
      break
    case 'track':
    case 'led_track':
      pivotY = -0.06
      faceDepth = (t.id === 'track' ? 0.1 : 0.08) + 0.001
      xs = [-w / 2, -w / 6, w / 6, w / 2]
      break
    case 'led_linear':
      // Rotate about the bar centre and keep the highest edge on the mount.
      pivotY = -(h * Math.abs(direction[1]) + d * Math.abs(direction[2])) / 2
      faceDepth = h / 2 + 0.001
      break
  }
  const origins = xs.map((x): XYZ => [x, pivotY + direction[1] * faceDepth, direction[2] * faceDepth])
  return { origins, direction, tilt, pivotY, faceDepth }
}
