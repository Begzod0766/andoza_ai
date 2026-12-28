import { expect, it } from "vitest"
import { PerspectiveCamera, Vector3 } from "three"
import { fitRoomDistance } from "@/lib/orbitZoom"
import { applyPhoneFraming } from "./PhoneFraming"
import { CAMERA_FOV } from "./constants"
import { getCamera } from "./helpers"
import { landscapeOverview } from "./landscapeOverview"

it.each([[844, 390], [740, 360], [1024, 768], [1710, 896], [1280, 720]])(
  "fits the floor above the bottom controls and keeps the far walls at %i × %i", (width, height) => {
    for (const [W, D, H] of [[16, 14, 3], [4, 3.5, 2.7], [2, 2, 2.7], [5.6, 4.8, 2.8], [9, 2, 3], [2, 9, 3]]) {
      const base = getCamera("corner", W, D, H)
      const pose = landscapeOverview(base, W, D, H, height)
      const camera = new PerspectiveCamera(CAMERA_FOV, width / height, 0.1, 100)
      applyPhoneFraming(camera, true, width, height)
      camera.position.set(...pose.position)
      camera.lookAt(...pose.target)
      camera.updateMatrixWorld()
      expect(camera.position.distanceTo(new Vector3(...pose.target))).toBeLessThan(fitRoomDistance({W,D,H}, CAMERA_FOV, width / height))
      for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) for (const y of [0, H]) {
        if (y && x < 0 && z < 0) continue // two cutaway walls
        const p = new Vector3(x, y, z).project(camera)
        expect(Math.abs(p.x)).toBeLessThan(1)
        expect(Math.abs(p.y)).toBeLessThan(1)
        if (y === 0) expect((1 + p.y) * height / 2).toBeGreaterThan(62)
      }
    }
  }
)
