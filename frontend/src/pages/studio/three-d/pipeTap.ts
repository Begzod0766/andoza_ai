import * as THREE from "three";
import { multiTouchGuard, type MultiTouchGuard } from "@/lib/multiTouchGuard";
import { DRAG_SLOP_PX, claimItemPress } from "./pressDrag";
import { tapNote } from "@/lib/tapDebug";

/** A press held this long, ms, is not a tap. */
export const PIPE_TAP_MS = 500;

/**
 * How far, px, a finger may roll on a tap: the browser's own click forgives about this much, and the wall
 * behind opens its ring on that click. At the camera's 6 px a quick tap on a pipe was lost and nothing
 * opened (phone QA 2026-11-29). A mouse keeps DRAG_SLOP_PX.
 */
export const PIPE_TOUCH_SLOP_PX = 12;
const slop = (e: PointerEvent) => (e.pointerType === "touch" ? PIPE_TOUCH_SLOP_PX : DRAG_SLOP_PX);

/** How much nearer than the pipe, m, an item may be to win the press... and how much farther it still does. */
const ITEM_MARGIN = 0.15;

/**
 * Whether an item (a point disc, the riser, a rail, a machine, furniture: anything marked
 * `userData.pressItem`, itself or by a parent) is under the press in front of the pipe, or within
 * 0.15 m behind it. Then the press is the item's, and the pipe is not tapped.
 */
export function itemInFront(intersections: ReadonlyArray<{ object: THREE.Object3D; distance: number }>, pipeDistance: number): boolean {
  return intersections.some(({ object, distance }) => {
    if (distance >= pipeDistance + ITEM_MARGIN) return false;
    for (let o: THREE.Object3D | null = object; o; o = o.parent) if (o.userData?.pressItem) return true;
    return false;
  });
}

/**
 * Whether the pipe's `click` stops there. R3F hands the click that trails a press to every object the press hit
 * that has an `onClick`, so a pipe in front of a door or window must stop it, or the opening's hit plane (behind
 * the wall face) takes it and its editor opens. Same rule as the press: an item in front keeps it.
 */
export function pipeClickStops(intersections: ReadonlyArray<{ object: THREE.Object3D; distance: number }>, pipeDistance: number): boolean {
  return !itemInFront(intersections, pipeDistance);
}

/** The tube's radius, m: a finger's on a phone, a pointer's elsewhere. Safe where there is no matchMedia. */
export function pipeHitRadius(): number {
  const coarse = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  return coarse ? 0.05 : 0.03;
}

/**
 * A press on a pipe that is a tap if it ends within PIPE_TAP_MS, moved less than its slop and was
 * not joined by a second finger. It takes nothing from the camera: a drag or a pinch is OrbitControls'.
 */
export function createPipeTap(opts: {
  onTap: (e: PointerEvent) => void;
  pinch?: MultiTouchGuard;
  now?: () => number;
  target?: EventTarget;
}): { press(e: { pointerId: number; clientX: number; clientY: number }): void; dispose(): void } {
  const target = opts.target ?? window;
  const pinch = opts.pinch ?? multiTouchGuard();
  const now = opts.now ?? (() => Date.now());
  let p: { id: number; x: number; y: number; at: number } | null = null;

  const stop = () => {
    p = null;
    target.removeEventListener("pointermove", move as EventListener);
    target.removeEventListener("pointerdown", down as EventListener, true);
    target.removeEventListener("pointerup", up as EventListener);
    target.removeEventListener("pointercancel", cancel as EventListener);
  };
  function move(e: PointerEvent) {
    if (p && e.pointerId === p.id && Math.hypot(e.clientX - p.x, e.clientY - p.y) >= slop(e)) { tapNote("pipe-tap-drop", "moved: a drag"); stop(); }
  }
  function down(e: PointerEvent) {
    if (p && e.pointerId !== p.id) { tapNote("pipe-tap-drop", "another finger"); stop(); }
  }
  function up(e: PointerEvent) {
    if (!p || e.pointerId !== p.id) return;
    const { at, x, y } = p;
    stop();
    const held = now() - at;
    if (held >= PIPE_TAP_MS) { tapNote("pipe-tap-drop", `held ${held} ms`); return; }
    if (Math.hypot(e.clientX - x, e.clientY - y) >= slop(e)) { tapNote("pipe-tap-drop", "moved: a drag"); return; }
    if (pinch.multiTouchSince(at)) { tapNote("pipe-tap-drop", "pinch"); return; }
    tapNote("pipe-tap", `${held} ms`);
    opts.onTap(e);
  }
  function cancel(e: PointerEvent) {
    if (p && e.pointerId === p.id) { tapNote("pipe-tap-drop", "pointercancel"); stop(); }
  }

  return {
    press(e) {
      stop();
      claimItemPress();
      p = { id: e.pointerId, x: e.clientX, y: e.clientY, at: now() };
      target.addEventListener("pointermove", move as EventListener);
      target.addEventListener("pointerdown", down as EventListener, true);
      target.addEventListener("pointerup", up as EventListener);
      target.addEventListener("pointercancel", cancel as EventListener);
    },
    dispose: stop,
  };
}
