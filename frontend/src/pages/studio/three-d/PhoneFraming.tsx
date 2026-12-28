import { useLayoutEffect } from "react";
import { useThree } from "@react-three/fiber";
import type { Camera, PerspectiveCamera } from "three";

/** How much bigger the phone's free view draws the room (spec 2026-12-01). */
export const PHONE_ZOOM = 1.08;
/** How far down the room is drawn, as a share of the canvas height (before the zoom). */
export const PHONE_SHIFT = 0.08;

/**
 * The part of the full image a phone's free view shows (`camera.setViewOffset`): a little
 * smaller than the whole, so the room is drawn bigger, and taken from higher up, so the room
 * lands lower on the screen — the walls and the floor under the thumb, not in the top half with
 * the bottom third empty. The orbit's pivot is not touched: the room turns as it did.
 */
export function phoneViewOffset(width: number, height: number): { x: number; y: number; w: number; h: number } {
  // Only portrait has spare vertical space below the room. Applying the
  // thumb offset after a landscape fit pushes the floor behind undo/redo.
  if (width >= height) return { x: 0, y: 0, w: width, h: height };
  const w = width / PHONE_ZOOM;
  const h = height / PHONE_ZOOM;
  return { x: (width - w) / 2, y: (height - h) / 2 - PHONE_SHIFT * height, w, h };
}

/** The editor owns the projection while an opening is selected. A canvas
 * resize may run the R3F layout effect after the DOM ResizeObserver. */
const editors = new WeakMap<Camera, () => void>()
export function ownOpeningProjection(cam: PerspectiveCamera, fit: () => void) {
  const active = !!cam.view?.enabled
  editors.set(cam, fit)
  return (width: number, height: number) => {
    editors.delete(cam)
    if (width > 0 && height > 0) {
      cam.aspect = width / height
      applyPhoneFraming(cam, active, width, height)
      cam.updateProjectionMatrix()
    }
  }
}

/** Sets the phone's view offset on `camera` while `active`, clears it otherwise. */
export function applyPhoneFraming(camera: Camera, active: boolean, width: number, height: number) {
  const cam = camera as PerspectiveCamera;
  if (!cam.isPerspectiveCamera) return;
  const editor = editors.get(cam)
  if (editor) { editor(); return }
  if (active && width > 0 && height > 0) {
    const o = phoneViewOffset(width, height);
    cam.setViewOffset(width, height, o.x, o.y, o.w, o.h);
  } else if (cam.view?.enabled) {
    cam.clearViewOffset();
  }
}

/**
 * Inside the Canvas: the phone's free view drawn lower and bigger. Only `active` in the free
 * view on a phone; the fixed cameras, the 360 and the top view are left exactly as they were,
 * so renders and saved pictures do not change.
 */
export function PhoneFraming({ active }: { active: boolean }) {
  const camera = useThree((s) => s.camera);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  useLayoutEffect(() => {
    applyPhoneFraming(camera, active, width, height);
    return () => applyPhoneFraming(camera, false, width, height);
  }, [camera, active, width, height]);
  return null;
}
