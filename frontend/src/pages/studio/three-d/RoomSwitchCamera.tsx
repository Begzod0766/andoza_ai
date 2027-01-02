import { useLayoutEffect, useRef, type RefObject } from "react";
import { useThree } from "@react-three/fiber";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { useRoomStore } from "@/store/roomStore";
import { arriveRoomSwitch, endRoomSwitch, leaveView, shiftedPose, type RoomSwitch } from "@/lib/roomSwitch";
import { aspectOf } from "./canvasProbes";

/**
 * The canvas half of a seamless room switch (lib/roomSwitch).
 *
 * The room opened by a tap gets a new scene, so there are two halves here: the tap records the
 * camera pose, and the scene for the room switched to takes it up, moved with the flat,
 * before its first frame. The store is read as the scene mounts and never followed: it takes the next
 * room while the old scene is still there, off the page, for a moment, and that one must not take the switch.
 *
 * The switch ends once the page has framed the room for the canvas's real shape (`viewAspect`), which takes
 * it a few renders: until then every new framing would send the camera away from the view kept
 * (CameraAnimator stands down meanwhile). Mounted after CameraAnimator, so its effect for that last
 * framing has run by then, and after OrbitControls, so the ref is set.
 *
 * Then the tap is replayed, two frames later, with the scene drawn from the camera kept: at the same
 * screen point it lands on the same wall or floor, belonging to the open room. It is dispatched on the
 * canvas's wrapper, which is where react-three-fiber listens, and not on the canvas itself, where the
 * orbit controls listen and would take a synthetic press for a drag.
 */
export function RoomSwitchCamera({ controlsRef, viewAspect, sceneDrawn = true }: {
  sceneDrawn?: boolean;
  controlsRef: RefObject<OrbitControlsImpl | null>;
  /** The canvas's shape the page's framing was last worked out for. */
  viewAspect: number;
}) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  /** The switch this scene was opened by, until its tap is replayed. */
  const opened = useRef<RoomSwitch | null>(null);

  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!opened.current) {
      const sw = arriveRoomSwitch(useRoomStore.getState().roomId);
      if (sw?.view && controls) {
        opened.current = sw;
        const p = shiftedPose(sw, sw.view.position);
        const t = shiftedPose(sw, sw.view.target);
        camera.position.set(p.x, p.y, p.z);
        controls.target.set(t.x, t.y, t.z);
        controls.update();
      } else {
        // None, one whose room never opened, or one with no view to keep: this room opens as any other.
        endRoomSwitch();
      }
    }
    return () => {
      // Off at a camera station and in the 360, where the camera does not look at what it orbits.
      if (controls?.enabled) leaveView({ position: camera.position.clone(), target: controls.target.clone() });
    };
  }, [camera, controlsRef]);

  // An aspect match can precede the first frame of the new room. A raycast
  // during the loading fallback has no floor or walls to pick.
  const framed = sceneDrawn && aspectOf(size) === viewAspect;
  useLayoutEffect(() => {
    const sw = opened.current;
    if (!sw || !framed) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        opened.current = null;
        if (!endRoomSwitch(sw)) return;
        const host = gl.domElement.parentElement;
        if (host) replayTap(host, sw.tap.x, sw.tap.y);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [framed, gl]);

  return null;
}

function replayTap(target: Element, x: number, y: number) {
  const init = { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0 };
  const P = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
  target.dispatchEvent(new P("pointerdown", init));
  target.dispatchEvent(new P("pointerup", init));
  target.dispatchEvent(new MouseEvent("click", init));
}
