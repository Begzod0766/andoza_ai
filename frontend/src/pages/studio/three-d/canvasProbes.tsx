import { useEffect, useRef, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { fitRoomDistance } from "@/lib/orbitZoom";
import { CAMERA_FOV } from "./constants";

/*
 * Small components ThreeDCanvasScene.tsx mounts inside its Canvas to read what only the Canvas
 * knows: its size, its camera and its frames. They draw nothing.
 */

/**
 * Holds the zoom-out limit at "the whole room is visible", and no further.
 *
 * Its own component, and inside the Canvas, because it needs the viewport's
 * size and `useThree` only works in a component the Canvas renders — calling
 * it in the one that RENDERS the Canvas is a crash, and this app has shipped
 * that crash to production once already.
 *
 * It writes the limit onto the controls rather than passing it as a prop so
 * that the one place the fit is computed is the one place that knows both the
 * room and the viewport. Both matter: a taller room needs more distance, and
 * so does a narrower window — a phone held upright is much narrower across
 * than it is tall, and the limit has to answer to whichever direction runs out
 * of frame first.
 */
export function OrbitZoomLimit({ controlsRef, W, D, H }: {
  controlsRef: MutableRefObject<OrbitControlsImpl | null>
  W: number; D: number; H: number
}) {
  const { size, invalidate, camera } = useThree()
  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) return
    controls.maxDistance = fitRoomDistance(
      { W, D, H }, CAMERA_FOV, size.width / Math.max(size.height, 1),
    )
    // At phone aspect a long flat can be more than 60 m away even at
    // normal framing. Its far rooms must survive a full zoom out, too.
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.far = Math.max(60, controls.maxDistance + Math.hypot(W, D, H))
      camera.updateProjectionMatrix()
    }
    // A camera already further out than the new limit has to come back in, or
    // the room stays a postage stamp until the user happens to zoom.
    if (controls.getDistance() > controls.maxDistance) {
      controls.dollyIn(controls.getDistance() / controls.maxDistance)
      controls.update()
      invalidate()
    }
  }, [controlsRef, W, D, H, size.width, size.height, invalidate, camera])
  return null
}

/** The canvas's width / height, to two decimals, so a resize settles. */
export function aspectOf(size: { width: number; height: number }): number {
  return Math.round((size.width / Math.max(size.height, 1)) * 100) / 100
}

/** Reports the canvas's shape (`aspectOf`) to the scene that renders the Canvas. */
export function ViewAspect({ onChange }: { onChange: (aspect: number) => void }) {
  const { size } = useThree()
  const aspect = aspectOf(size)
  useEffect(() => { onChange(aspect) }, [aspect, onChange])
  return null
}

/** Calls `onDrawn` once, on the first frame it is rendered in — and again on the next frame
 *  after `onDrawn` changes (the page hands a new one for another room). */
export function FirstFrame({ onDrawn }: { onDrawn?: () => void }) {
  const done = useRef(false);
  useEffect(() => { done.current = false; }, [onDrawn]);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    onDrawn?.();
  });
  return null;
}
