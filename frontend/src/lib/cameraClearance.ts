/**
 * Keeping a placed fixture out of the camera's face.
 *
 * A chandelier hangs 0.5–0.9 m below the ceiling, which is right where the
 * studio's overview camera flies when it is zoomed in, and where the 360 and
 * corner cameras stand. With the camera inside or against the fixture, the
 * fixture filled the screen and — worse — took every tap, so the view could
 * not be turned, zoomed or reset: only a long-press delete got the room back
 * (QA J4, 2026-12-03).
 *
 * So a fixture within reach of the camera stands aside: it is not drawn and
 * not hit-tested until the camera moves off. The light it gives stays on —
 * that comes from the pooled emitters, not from the fixture's body.
 */

/** How close the camera may come to a fixture's outline, metres, before the
 *  fixture stands aside. About an arm's length: nearer than this, it is no
 *  longer something being looked at but something in the way. */
export const CAMERA_CLEARANCE_M = 0.35

type Vec3 = { x: number; y: number; z: number }

/** Half the diagonal of the fixture's catalogue box — a sphere that holds it. */
export function fixtureRadiusM(sizeM: { w: number; d: number; h: number }): number {
  return Math.hypot(sizeM.w, sizeM.d, sizeM.h) / 2
}

/** Whether a fixture of `radiusM` centred at `centre` is in the camera's way. */
export function blocksCamera(camera: Vec3, centre: Vec3, radiusM: number): boolean {
  const d = Math.hypot(camera.x - centre.x, camera.y - centre.y, camera.z - centre.z)
  return d < radiusM + CAMERA_CLEARANCE_M
}
