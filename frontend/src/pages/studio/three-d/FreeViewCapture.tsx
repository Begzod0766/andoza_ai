import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { captureViewCanvas } from "@/lib/panorama360";
import { renderSizeFor, type RenderAspect } from "@/lib/roomCameras";
import { freeStillShape } from "@/lib/freeViewStill";

const EVENT = "andoza:capture-free-view";

/**
 * 6b (spec 2026-12-04): «Shu ko'rinishni rasmga olish» — a free still of whatever the camera shows
 * now, from any angle the user turned to or a ready view put it at. The same picture path as a
 * corner camera's (captureViewCanvas → ViewStillSheet), so it is a plain 3D picture: no AI, no credit.
 * Taken from the camera itself rather than the orbit's pivot, so it is right in every mode.
 */
export function FreeViewCapture({ onCaptured }: {
  onCaptured?: (canvas: HTMLCanvasElement, aspect: RenderAspect, free: true) => void;
}) {
  const { camera, gl, scene, size, invalidate } = useThree();
  useEffect(() => {
    if (!onCaptured) return;
    const handler = () => {
      const persp = camera as THREE.PerspectiveCamera;
      const shape = freeStillShape(size.width, size.height, persp.fov);
      const dir = camera.getWorldDirection(new THREE.Vector3());
      const pose = { position: camera.position.clone(), target: camera.position.clone().add(dir) };
      const target = renderSizeFor(shape.aspect, gl.capabilities.maxTextureSize);
      onCaptured(captureViewCanvas(gl, scene, pose, target, shape.verticalFovDeg), shape.aspect, true);
      invalidate();
    };
    window.addEventListener(EVENT, handler);
    return () => window.removeEventListener(EVENT, handler);
  }, [camera, gl, scene, size.width, size.height, onCaptured, invalidate]);
  return null;
}

/** What the camera list's «Shu ko'rinishni rasmga olish» asks for. */
export function requestFreeViewCapture() {
  window.dispatchEvent(new Event(EVENT));
}
