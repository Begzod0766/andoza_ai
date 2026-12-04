/**
 * 6b (spec 2026-12-04): a still of the view on screen, from any angle — not only the four corner
 * cameras. The picture takes the standard shape nearest the screen's (an upright phone 9:16, a wide
 * screen 16:9) and keeps the screen's HORIZONTAL angle, so it holds the same width of room the
 * user framed; the other shape's extra or missing height is the one thing that can differ.
 */
import { RENDER_ASPECTS, verticalFovFor, type RenderAspect } from "./roomCameras";

export function freeStillShape(
  viewWidth: number,
  viewHeight: number,
  verticalFovDeg: number,
): { aspect: RenderAspect; verticalFovDeg: number } {
  const viewAspect = viewWidth / Math.max(viewHeight, 1);
  const aspect = RENDER_ASPECTS.find((a) => (viewAspect < 1 ? a.width < a.height : a.width >= a.height)) ?? RENDER_ASPECTS[0];
  const hFovDeg = (2 * Math.atan(Math.tan((verticalFovDeg * Math.PI) / 360) * viewAspect) * 180) / Math.PI;
  return { aspect, verticalFovDeg: verticalFovFor(aspect.width / aspect.height, hFovDeg) };
}
