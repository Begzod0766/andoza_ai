/**
 * The Studio tour's camera rules (spec 2026-12-02, studio-qollanma-yangilash, K2): before every
 * step the camera is checked against the room's normal view, and taken back to it when it is off,
 * so each step's card and hand land on a clean picture whatever the user did to the view.
 */
type Vec3 = readonly [number, number, number];
export type CameraPose = { position: Vec3; target: Vec3 };

// Ref identity is stable per canvas even when OrbitControls mounts late.
export const pendingCameraPose = new WeakMap<object, CameraPose>();

/** How far off counts as off: this share of the room's diagonal, for the camera or its target. */
export const CAMERA_OFF_SHARE = 0.05;
/** The longest the tour waits for the camera to arrive before showing the step anyway. */
export const CAMERA_SETTLE_MAX_MS = 1200;
/** A target must sit at least this far inside every screen edge. */
export const FIT_MARGIN_PX = 8;

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The farther of the camera's and its target's distances from the normal view. */
export function cameraDistance(pose: CameraPose, clean: CameraPose): number {
  return Math.max(dist(pose.position, clean.position), dist(pose.target, clean.target));
}

/** Whether the camera is off the room's normal view — more than 5% of the diagonal away. */
export function cameraOffClean(pose: CameraPose, clean: CameraPose, roomDiagonal: number): boolean {
  // A room with no size yet still counts a visible move (10 cm) as off.
  const limit = Math.max(roomDiagonal * CAMERA_OFF_SHARE, 0.1);
  return cameraDistance(pose, clean) > limit;
}

/**
 * How long CameraAnimator takes to cover `distance` metres: it closes 10% of the gap a frame and
 * stops within 1.5 cm (CameraControls). Capped at CAMERA_SETTLE_MAX_MS.
 */
export function settleMs(distance: number): number {
  if (distance <= 0.015) return 0;
  const frames = Math.ceil(Math.log(0.015 / distance) / Math.log(0.9));
  return Math.min(CAMERA_SETTLE_MAX_MS, Math.round(frames * (1000 / 60)) + 100);
}

/** Whether a box sits wholly on screen, FIT_MARGIN_PX inside every edge. */
export function fitsOnScreen(
  box: { left: number; top: number; width: number; height: number },
  vw: number,
  vh: number,
  margin = FIT_MARGIN_PX,
): boolean {
  return box.left >= margin && box.top >= margin
    && box.left + box.width <= vw - margin && box.top + box.height <= vh - margin;
}
