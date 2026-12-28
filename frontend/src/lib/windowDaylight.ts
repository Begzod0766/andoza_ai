import { openingCentreOnWall, openingWallFrames, type OpeningWallFrame } from './openingFrames'
import type { RoomGeometry, WallElement } from '@/store/types'
import { Object3D, RectAreaLight, UniformsLib, Vector3 } from 'three'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'

// A single lookup table shared between interactive and photo rendering.
export function prepareAreaLights() {
  if (!('LTC_FLOAT_1' in UniformsLib)) RectAreaLightUniformsLib.init()
}

/** Keep the light attached to the opening even when the wall fades during orbit.
 * The frame faces local +Z, whereas the emitter shines toward local -Z. */
export function windowEmitters(root: Object3D, geometry: RoomGeometry, daylight: boolean) {
  if (!daylight) return []
  // A cutaway unmounts the window mesh. Resolve the same physical openings
  // from the room plan so turning the camera never switches the daylight.
  const openings: { frame: OpeningWallFrame; el: WallElement; w: number; h: number }[] = []
  for (const frame of Object.values(openingWallFrames(geometry))) {
    for (const el of frame.elements) {
      if (el.type === 'eshik' || el.shopPhotoUrl) continue
      const w = el.width / 1000, h = el.height / 1000
      if (!Number.isFinite(w * h) || w <= 0 || h <= 0) continue
      openings.push({ frame, el, w, h })
    }
  }
  // Limit both per-fragment cost and total panel flux in rooms with full-height glazing.
  const main = openings.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 2)
  const area = main.reduce((sum, a) => sum + a.w * a.h, 0)
  return main.map(({ frame, el, w, h }) => {
    const light = new RectAreaLight(0xe8f4ff, 1.55 * Math.min(1, 3.5 / area), w, h)
    light.position.copy(root.localToWorld(new Vector3(...openingCentreOnWall(frame, el, -0.4))))
    root.getWorldQuaternion(light.quaternion)
    light.rotateY(frame.yaw + Math.PI)
    light.userData.studioDaylight = true
    return light
  })
}
