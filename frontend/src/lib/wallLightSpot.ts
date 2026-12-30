import type { PlacedLight, RoomGeometry } from '@/store/types'
import { roomModel } from './aiDesignLayout'
import { lightType, type LightType } from './lightCatalog'
import { freeHangAlongMm, hungPose, wallObstacleSolids, hungSolid } from './furnitureMount'
import type { Solid } from './wallItemClash'

/** Resolve the same wall coordinates as fixturePose. Keep clear of the wall's
 * openings, including those borrowed from the room on the other side. */
export function wallLightSpot(geometry: RoomGeometry, lights: PlacedLight[], light: PlacedLight, type: LightType, ceilingMm: number, selectedWall?: string): PlacedLight | null {
  const { walls, offsetMm } = roomModel(geometry)
  const size = type.sizeM
  if (size.h * 1000 > ceilingMm) return null
  const height = Math.min(ceilingMm / 1000 - size.h / 2, Math.max(size.h / 2, light.wallHM ?? type.wallHM ?? 1.8))
  const bottom = (height - size.h / 2) * 1000
  for (const wall of walls) {
    if (selectedWall && wall.id !== selectedWall) continue
    const along = (x: number, z: number) => (x - offsetMm.x - wall.midX * 1000) * wall.dirX
      + (z - offsetMm.z - wall.midZ * 1000) * wall.dirZ + wall.length * 500
    const others: Solid[] = []
    for (const l of lights) {
      if (l.id === light.id || l.wallId !== wall.id) continue
      const spec = lightType(l.type)
      const at = hungPose(geometry, wall.id, along(l.xMm, l.zMm), spec.sizeM)
      if (at) others.push(hungSolid(at, spec.sizeM, ((l.wallHM ?? spec.wallHM ?? 1.8) - spec.sizeM.h / 2) * 1000))
    }
    const a = freeHangAlongMm(geometry, wall.id, along(light.xMm, light.zMm), size, bottom,
      wallObstacleSolids(geometry, wall.id, { others }))
    if (a === null) continue
    const pose = hungPose(geometry, wall.id, a, size)!
    return { ...light, wallId: wall.id, xMm: Math.round(pose.x + offsetMm.x), zMm: Math.round(pose.y + offsetMm.z),
      rotation: pose.rotation, wallHM: height }
  }
  return null
}
