import { describe, expect, it } from "vitest"
import { PerspectiveCamera, Vector3 } from "three"
import { fitRoomDistance } from "@/lib/orbitZoom"
import { applyPhoneFraming } from "./PhoneFraming"
import { BASE_DEPTH_M, CAMERA_FOV, CUT_EDGE_M } from "./constants"
import { overviewFraming } from "./overviewFraming"

const viewports = [
  [844, 390], [740, 360], [1024, 768], [1710, 896], [1280, 720],
  [320, 568], [360, 800], [390, 844], [390, 400], [768, 1024],
]

describe.each(["studio", "shared"] as const)("%s overview", view => {
  const shared = view === "shared"
  it.each(viewports)("keeps the entire cutaway clear of controls at %i × %i", (width, height) => {
    const aspect = width / height
    const fov = shared ? 45 : CAMERA_FOV
    for (const [W, D, H] of [[16, 14, 3], [4, 3.5, 2.7], [2, 2, 2.7], [5.6, 4.8, 2.8], [9, 2, 3], [2, 9, 3], [1, 1, 4]]) {
      const pose = overviewFraming(W, D, H, aspect, height, view)
      const camera = new PerspectiveCamera(fov, aspect, 0.1, 100)
      applyPhoneFraming(camera, !shared, width, height)
      camera.position.set(...pose.position)
      camera.lookAt(...pose.target)
      camera.updateMatrixWorld()
      expect(camera.position.distanceTo(new Vector3(...pose.target))).toBeLessThan(fitRoomDistance({ W, D, H }, fov, aspect))
      expect(pose.target[1]).toBeGreaterThan(0)
      const halfW = W / 2 + CUT_EDGE_M, halfD = D / 2 + CUT_EDGE_M
      for (const x of [-halfW, halfW]) for (const z of [-halfD, halfD]) for (const y of [-BASE_DEPTH_M, H + CUT_EDGE_M]) {
        if (y > 0 && (shared ? x > 0 && z > 0 : x < 0 && z < 0)) continue
        const p = new Vector3(x, y, z).project(camera)
        expect(Math.abs(p.x)).toBeLessThan(0.921)
        expect((1 - p.y) * height / 2).toBeGreaterThan(shared ? 62 : 40)
        expect((1 + p.y) * height / 2).toBeGreaterThan(shared ? 54 : 62)
      }
    }
  })
})

it("uses more of the available width on desktop without cutting the floor off", () => {
  const W = 4, D = 3.5, H = 2.7, aspect = 1710 / 896
  const pose = overviewFraming(W, D, H, aspect, 896)
  const camera = new PerspectiveCamera(CAMERA_FOV, aspect, 0.1, 100)
  camera.position.set(...pose.position)
  camera.lookAt(...pose.target)
  camera.updateMatrixWorld()
  const x = W / 2 + CUT_EDGE_M, z = D / 2 + CUT_EDGE_M
  const left = new Vector3(x, H + CUT_EDGE_M, -z).project(camera)
  const right = new Vector3(-x, H + CUT_EDGE_M, z).project(camera)
  // The old sphere-based view covered 45% of this viewport.
  expect((right.x - left.x) / 2).toBeGreaterThan(0.53)
})
