import { openingWallFrames } from './openingFrames'
import type { RoomGeometry } from '@/store/types'

function fill(x: number, z: number) {
  // Three normalizes directional-light positions, so keep their magnitude
  // in the intensity. Both lights stay horizontal and leave the floor alone.
  return { position: [x, 0, z] as [number, number, number], strength: Math.hypot(x, z) }
}

/**
 * Steer the two existing wall fills towards the glazed side of a single room.
 * Their four axis projections still sum to 2 (the calibrated average of 0.5
 * per wall). The side facing a window receives more sky bounce than the wall
 * carrying it. No LTC tables, shadow maps or per-frame work on the phone.
 */
export function windowFills(geometry: RoomGeometry | null, floorArea: number) {
  let x = 0, z = 0, area = 0
  if (geometry) {
    for (const frame of Object.values(openingWallFrames(geometry))) {
      for (const opening of frame.elements) {
        if (opening.type === 'eshik' || opening.shopPhotoUrl) continue
        const glass = opening.width * opening.height / 1e6
        if (!(opening.width > 0 && opening.height > 0 && Number.isFinite(glass))) continue
        // Normals point in. A directional light's position points out.
        x -= frame.nX * glass
        z -= frame.nZ * glass
        area += glass
      }
    }
  }
  // Small panes only nudge the light. Opposite windows cancel, restoring
  // the original +Z/-Z pair, just like a room without exterior glazing.
  const scale = Math.max(1, floorArea * 0.1, area)
  const spread = Math.min(1, Math.hypot(x, z) / scale) * 0.5
  const dx = 0.42 * x / scale, dz = 0.42 * z / scale
  return [fill(spread + dx, 1 - spread + dz), fill(-spread + dx, -1 + spread + dz)]
}
