import { useEffect, useMemo, useRef, type RefObject } from "react";
import { pendingCameraPose } from "@/lib/tourCamera";
import { roomSwitchUnderWay } from "@/lib/roomSwitch";
import { useFrame, useThree } from "@react-three/fiber";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { PINCH_ZOOM_SPEED, applyUniformZoom, pinchMinDistance } from "@/lib/orbitZoom";
import { DOUBLE_TAP_MS } from "@/lib/doubleTapSelect";
import { tapNote } from "@/lib/tapDebug";
import { itemPressClaimed } from "./pressDrag";

/**
 * Camera/orbit-control helpers: double-click-to-focus, the auto-clear
 * workaround the postprocessing composer requires, a dev-only scene handle,
 * and the preset camera animator. Split out of ThreeDPage.tsx — see that
 * file's header comment for the full picture.
 */

/** A press that moves further than this is a drag, not a tap (px). */
const TAP_MOVE_PX = 10;
/** The second tap of a double tap lands within this of the first (px). */
const DOUBLE_TAP_PX = 30;

// Double-click navigation: focus the orbit pivot on whatever was clicked;
// double-clicking empty space recenters on the room.
export function DoubleClickFocus({
  controlsRef,
  onEmpty,
  onFocus,
}: {
  controlsRef: RefObject<OrbitControlsImpl | null>;
  onEmpty: () => void;
  /** The pivot moved to what was tapped: the view is the user's own now (tester item 6). */
  onFocus?: () => void;
}) {
  const { gl, camera, scene } = useThree();
  const rc = useMemo(() => new THREE.Raycaster(), []);
  const goal = useRef<THREE.Vector3 | null>(null);
  const onEmptyRef = useRef(onEmpty);
  onEmptyRef.current = onEmpty;
  const onFocusRef = useRef(onFocus);
  onFocusRef.current = onFocus;

  useEffect(() => {
    const el = gl.domElement;
    const onDbl = (e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        -((e.clientY - r.top) / r.height) * 2 + 1,
      );
      rc.setFromCamera(ndc, camera);
      const hit = rc.intersectObjects(scene.children, true).find((h) => {
        const mesh = h.object as THREE.Mesh;
        if (!mesh.isMesh || !mesh.visible) return false;
        const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        // skip invisible hit-helpers (transparent opacity-0 planes)
        return !(m && m.transparent && m.opacity < 0.05);
      });
      if (hit) { goal.current = hit.point.clone(); onFocusRef.current?.(); tapNote("camera-focus", "double tap: the pivot moves to what was tapped"); }
      else { tapNote("camera-recentre", "double tap on empty space"); onEmptyRef.current(); }
    };
    // A double tap read from pointer events, not `dblclick` (#173): a `dblclick` listener makes iOS
    // WebKit hold every tap ~350 ms for a possible second one, and a drag started in that window (the
    // first drag right after closing the ring) was taken as that second tap and never orbited.
    let down: { x: number; y: number } | null = null;
    let lastTap: { x: number; y: number; at: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.isPrimary === false) { down = null; return; } // a pinch's second finger
      down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_MOVE_PX) { lastTap = null; return; }
      // A press an item took (a pipe, a point, a rail, the riser) is that item's tap, not half of a double
      // tap: a pipe and then a pipe beside it within 350 ms swung the camera onto the second (Safari QA #420).
      if (itemPressClaimed()) { lastTap = null; return; }
      const now = Date.now();
      if (lastTap && now - lastTap.at < DOUBLE_TAP_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_TAP_PX) {
        lastTap = null;
        onDbl(e);
      } else {
        lastTap = { x: e.clientX, y: e.clientY, at: now };
      }
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
    };
  }, [gl, camera, scene, rc]);

  useFrame(() => {
    const c = controlsRef.current;
    if (!c || !goal.current) return;
    c.target.lerp(goal.current, 0.18);
    if (c.target.distanceTo(goal.current) < 0.01) goal.current = null;
    c.update();
  });

  return null;
}


// Every frame, before anything else draws.
//
// postprocessing's EffectComposer turns the renderer's auto-clear OFF the
// moment it attaches — permanently, by design, and it never puts it back.
// Anything that then renders into its own target draws on top of whatever was
// there last frame instead of a clean buffer. drei's ContactShadows is exactly
// that: it re-renders the room into a shadow texture every frame, so with
// auto-clear off each frame's silhouette is stacked on the previous ones and
// furniture leaves its old shadow smeared across the floor after being moved.
// The same stale-buffer problem hits the main view once the composer unmounts
// (a PerformanceMonitor decline does that) and r3f goes back to drawing
// directly.
//
// Restoring the flag is safe for the composer itself: @react-three/postprocessing
// sets auto-clear explicitly around its own pass and restores it afterwards,
// so it never reads the value we put back.
//
// Priority is negative so this runs ahead of every default-priority useFrame —
// ContactShadows' included. r3f only treats priority > 0 as "takes over
// rendering", so a negative one just orders the callback first.
export function KeepAutoClear() {
  const gl = useThree((s) => s.gl);
  useFrame(() => {
    if (!gl.autoClear) gl.autoClear = true;
  }, -1);
  return null;
}


// Dev-only: expose the live scene graph for debugging / smoke checks
export function DevSceneHandle() {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__scene = scene;
    }
  }, [scene]);
  return null;
}


// ─── Camera animator (lerp, no Canvas remount) ────────────────────────────────

export function CameraAnimator({
  target,
  position,
  controlsRef,
  version,
  instant = false,
}: {
  target: [number, number, number];
  position: [number, number, number];
  controlsRef: RefObject<OrbitControlsImpl | null>;
  version: string | number;
  /** Jump instead of gliding (the system asks for reduced motion). */
  instant?: boolean;
}) {
  const { camera } = useThree();
  const targetPos = useMemo(() => new THREE.Vector3(...position), [position]);
  const targetLookAt = useMemo(() => new THREE.Vector3(...target), [target]);

  // Only animate when preset changes — stop once arrived or user starts dragging
  const isAnimating = useRef(false);
  const userDragging = useRef(false);
  const manual = useRef<typeof version | null>(null);
  const activeVersion = useRef(version);

  // Trigger animation when target changes OR when version bumps (same preset re-clicked)
  useEffect(() => {
    // Not while a tapped neighbour is being opened in place: its new size
    // re-derives this framing, and the whole point is that the view stays
    // where the user had it (lib/roomSwitch).
    activeVersion.current = version;
    if (manual.current !== version) manual.current = null;
    if (roomSwitchUnderWay() || manual.current !== null || userDragging.current) {
      isAnimating.current = false;
      return;
    }
    isAnimating.current = true;
    pendingCameraPose.set(controlsRef, { position, target });
    return () => { pendingCameraPose.delete(controlsRef); };
  }, [position, target, version, controlsRef]);

  // Latest look-at destination for the drag-interrupt handler (the effect
  // below subscribes once, so it must not close over a stale vector)
  const lookAtRef = useRef(targetLookAt);
  useEffect(() => { lookAtRef.current = targetLookAt }, [targetLookAt]);

  // OrbitControls may mount a frame later or be replaced when WebGL recovers.
  const bound = useRef<OrbitControlsImpl | null>(null);
  const detach = useRef<(() => void) | null>(null);
  const bindControls = () => {
    const controls = controlsRef.current;
    if (bound.current === controls) return;
    detach.current?.();
    bound.current = controls;
    userDragging.current = false;
    if (!controls) return;
    const onStart = () => {
      // Grabbing the view mid-animation used to freeze the orbit target at a
      // mid-lerp point — rotation then pivoted around nowhere. Snap the pivot
      // to its destination (the room centre) before handing over control.
      if (isAnimating.current) {
        controls.target.copy(lookAtRef.current);
      }
      manual.current = activeVersion.current;
      pendingCameraPose.delete(controlsRef);
      userDragging.current = true;
      isAnimating.current = false;
    };
    const onEnd = () => { userDragging.current = false; };
    controls.addEventListener("start", onStart);
    controls.addEventListener("end", onEnd);
    detach.current = () => {
      controls.removeEventListener("start", onStart);
      controls.removeEventListener("end", onEnd);
      detach.current = null;
      bound.current = null;
    };
  };
  useEffect(() => {
    bindControls();
    return () => { detach.current?.(); };
    // The frame check handles a late change to .current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlsRef]);

  useFrame(() => {
    bindControls();
    if (!isAnimating.current || userDragging.current) return;
    // A station or a walk owns the camera while orbit controls are disabled.
    // Updating the orbit here would overwrite pitch and position every frame.
    if (controlsRef.current?.enabled === false) {
      pendingCameraPose.delete(controlsRef);
      isAnimating.current = false;
      return;
    }
    camera.position.lerp(targetPos, instant ? 1 : 0.1);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(targetLookAt, instant ? 1 : 0.1);
      controlsRef.current.update();
    }
    // Stop when close enough
    if (camera.position.distanceTo(targetPos) < 0.015) {
      camera.position.copy(targetPos);
      if (controlsRef.current) {
        controlsRef.current.target.copy(targetLookAt);
        controlsRef.current.update();
      }
      pendingCameraPose.delete(controlsRef);
      isAnimating.current = false;
    }
  });

  return null;
}


// ─── Pinch: proportional, and stopped at the room from outside ───────────────

/**
 * Puts the touch dolly on its own footing for the length of a two-finger
 * gesture (QA re-check 2026-11-05 R9).
 *
 * While two fingers are down, zoomSpeed is 1 — OrbitControls raises the
 * fingers' spread ratio to that power, and the wheel's distance-tuned value
 * made a small pinch leap (lib/orbitZoom PINCH_ZOOM_SPEED) — and, when the
 * gesture starts outside the room, minDistance holds the camera at the room's
 * shell (pinchMinDistance). Lifting a finger hands both back.
 *
 * `pinchingRef` is read by the controls' onChange, which retunes zoomSpeed for
 * the wheel on every change and would otherwise undo this mid-pinch.
 *
 * Touches are counted on the window in the capture phase, ahead of
 * OrbitControls' own pointerdown on the canvas, so the limits are in place
 * before the second finger's first move. A mouse is never a second finger.
 */
export function ProportionalPinch({ controlsRef, pinchingRef, W, D, H }: {
  controlsRef: RefObject<OrbitControlsImpl | null>;
  pinchingRef: { current: boolean };
  W: number; D: number; H: number;
}) {
  useEffect(() => {
    const down = new Set<number>();
    let savedMin: number | null = null;
    const begin = () => {
      const c = controlsRef.current;
      pinchingRef.current = true;
      if (!c) return;
      c.zoomSpeed = PINCH_ZOOM_SPEED;
      savedMin = c.minDistance;
      c.minDistance = pinchMinDistance(c.object.position, c.target, { W, D, H }, c.minDistance);
    };
    const end = () => {
      const c = controlsRef.current;
      pinchingRef.current = false;
      if (!c) { savedMin = null; return; }
      if (savedMin != null) c.minDistance = savedMin;
      savedMin = null;
      applyUniformZoom(c, Math.max(W, D));
    };
    const press = (e: Event) => {
      const p = e as PointerEvent;
      if (p.pointerType !== "touch") return;
      down.add(p.pointerId);
      if (down.size === 2) begin();
    };
    const release = (e: Event) => {
      const p = e as PointerEvent;
      if (!down.delete(p.pointerId)) return;
      if (down.size === 1) end();
    };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      if (pinchingRef.current) end();
    };
  }, [controlsRef, pinchingRef, W, D, H]);
  return null;
}


/** Closer than this, metres, and a press-and-release left the view where it was (a tap). */
const VIEW_MOVED_M = 0.01;

/**
 * Calls `onMoved` when the user turns, pans or zooms the camera themselves (tester item 6, spec
 * 2026-12-04): the ready view they had picked no longer holds, so the list stops marking it and
 * ⟲ shows. Read from the camera and pivot at the gesture's start and end, not from `start` alone:
 * OrbitControls fires `start` on every press, a tap on a wall included.
 */
export function watchViewMoved(
  controls: Pick<OrbitControlsImpl, "addEventListener" | "removeEventListener"> & { target: THREE.Vector3 },
  camera: THREE.Camera,
  onMoved: () => void,
): () => void {
  let from: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
  const onStart = () => { from = { position: camera.position.clone(), target: controls.target.clone() }; };
  const onEnd = () => {
    const f = from;
    from = null;
    if (!f) return;
    if (f.position.distanceTo(camera.position) > VIEW_MOVED_M || f.target.distanceTo(controls.target) > VIEW_MOVED_M) onMoved();
  };
  controls.addEventListener("start", onStart);
  controls.addEventListener("end", onEnd);
  return () => {
    controls.removeEventListener("start", onStart);
    controls.removeEventListener("end", onEnd);
  };
}

/** `watchViewMoved` on the scene's orbit controls. */
export function ViewMovedWatcher({ controlsRef, onMoved }: {
  controlsRef: RefObject<OrbitControlsImpl | null>;
  onMoved: () => void;
}) {
  const { camera } = useThree();
  const onMovedRef = useRef(onMoved);
  onMovedRef.current = onMoved;
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    return watchViewMoved(controls, camera, () => onMovedRef.current());
  }, [controlsRef, camera]);
  return null;
}
