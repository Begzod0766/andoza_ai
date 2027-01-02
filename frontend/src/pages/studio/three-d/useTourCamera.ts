import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { useWallFocusStore } from "@/store/wallFocusStore";
import { pendingCameraPose, CAMERA_SETTLE_MAX_MS, cameraDistance, cameraOffClean, settleMs, type CameraPose } from "@/lib/tourCamera";
import type { StudioTourStepId } from "@/lib/studioTour";

type Vec3 = [number, number, number];
/** The room's normal view, as the scene frames it, and the size "off" is measured against. */
export type TourCleanPose = { position: Vec3; target: Vec3; diagonal: number };
/** A pose for the camera to glide to, live while `version` is the scene's presetVersion. */
export type TourPoseOverride = { position: Vec3; target: Vec3; version: number };

const poseOf = (c: OrbitControlsImpl): CameraPose => ({
  position: c.object.position.toArray() as Vec3,
  target: c.target.toArray() as Vec3,
});

/**
 * The camera around the Studio tour (spec 2026-12-02, studio-qollanma-yangilash, K1–K4).
 *
 * - K1, as the tour's first step starts: a wall the camera was turned to is let go, and in a flat
 *   the current room is shown alone.
 * - K2, as every step starts (`prepare`, called by StudioTour): the camera is compared with the
 *   room's normal view (`cleanRef`, kept by the scene); more than 5% of the room's diagonal off, it
 *   glides back, and the step waits for it. Nothing is done during a step.
 * - K3: "?" pressed in a fixed camera or the 360 view (`wanted`) goes back to the 3D view, where the
 *   tour then opens; nothing is rendered and no request is sent. The camera JUMPS to the normal view
 *   in the frame the 3D comes back (`snapVersion`, CameraAnimator's `instant` while it is the
 *   scene's presetVersion): a glide showed the fixed camera's frame under the shade and put the
 *   first card at +1.27 s (QA #456 4a). The first step's check jumps too, should it still find the
 *   fixed camera's pose.
 * - K4, as the tour ends (`end`): the camera glides back to where it stood when the tour opened
 *   (`override`) and the flat's focus comes back — but a tour opened from a camera stays in 3D at
 *   the normal view.
 */
export function useTourCamera({
  controlsRef, presetVersion, setPresetVersion, focusedRoomId, setFocusedRoomId, roomId,
  panorama, cameraStation, setPanorama, setCameraStation, wanted,
}: {
  controlsRef: RefObject<OrbitControlsImpl | null>;
  presetVersion: number;
  setPresetVersion: Dispatch<SetStateAction<number>>;
  focusedRoomId: string | null;
  setFocusedRoomId: Dispatch<SetStateAction<string | null>>;
  roomId: string;
  panorama: boolean;
  cameraStation: number | null;
  setPanorama: (on: boolean) => void;
  setCameraStation: (station: number | null) => void;
  wanted: boolean;
}) {
  const cleanRef = useRef<TourCleanPose | null>(null);
  // A side/top view or a wall chip increments the focus nonce, not presetVersion.
  // The return pose must yield to either kind of request after the tour ends.
  const nonce = useWallFocusStore((s) => s.nonce);
  const [restore, setRestore] = useState<{ pose: TourPoseOverride; nonce: number; roomId: string } | null>(null);
  const override = restore?.nonce === nonce && restore.roomId === roomId ? restore.pose : null;
  const [snapVersion, setSnapVersion] = useState<number | null>(null);
  const live = useRef({ presetVersion, focusedRoomId, roomId });
  live.current = { presetVersion, focusedRoomId, roomId };
  const tour = useRef<{ begun: boolean; startPose: CameraPose | null; startFocus: string | null; fromCamera: boolean }>(
    { begun: false, startPose: null, startFocus: null, fromCamera: false },
  );

  /** Sends the camera to the normal view in one frame: a new presetVersion the animator jumps to. */
  const jump = useCallback(() => {
    const version = live.current.presetVersion + 1;
    live.current.presetVersion = version; // a second bump in the same tick goes one further
    setSnapVersion(version);
    setPresetVersion(version);
  }, [setPresetVersion]);

  useEffect(() => {
    if (!wanted || (!panorama && cameraStation == null)) return;
    tour.current.fromCamera = true;
    setPanorama(false);
    setCameraStation(null);
    jump();
  }, [wanted, panorama, cameraStation, setPanorama, setCameraStation, jump]);

  const prepare = useCallback((_id: StudioTourStepId, force: boolean): number => {
    const controls = controlsRef.current;
    const t = tour.current;
    let hold = 0;
    const first = !t.begun;
    if (!t.begun) {
      t.begun = true;
      t.startPose = pendingCameraPose.get(controlsRef) ?? (controls ? poseOf(controls) : null);
      t.startFocus = live.current.focusedRoomId;
      useWallFocusStore.getState().reset();
      if (live.current.focusedRoomId === null) {
        setFocusedRoomId(live.current.roomId);
        hold = CAMERA_SETTLE_MAX_MS;
      }
    }
    const clean = cleanRef.current;
    if (controls && clean) {
      const now = poseOf(controls);
      if (first && t.fromCamera) {
        // Straight from a fixed camera or the 360 view: whatever is left to move jumps.
        if (force || cameraOffClean(now, clean, clean.diagonal) || hold) jump();
        return Math.min(hold, 100);
      }
      if (force || cameraOffClean(now, clean, clean.diagonal)) {
        setPresetVersion((v) => v + 1);
        hold = Math.max(hold, settleMs(cameraDistance(now, clean)));
      }
    }
    const reduced = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    return reduced ? Math.min(hold, 100) : hold;
  }, [controlsRef, setFocusedRoomId, setPresetVersion, jump]);

  const end = useCallback(() => {
    const t = tour.current;
    tour.current = { begun: false, startPose: null, startFocus: null, fromCamera: false };
    if (!t.begun) return;
    if (t.startFocus !== live.current.focusedRoomId) setFocusedRoomId(t.startFocus);
    if (t.fromCamera || !t.startPose) return;
    const version = live.current.presetVersion + 1;
    setRestore({
      pose: { position: [...t.startPose.position] as Vec3, target: [...t.startPose.target] as Vec3, version },
      nonce: useWallFocusStore.getState().nonce, roomId: live.current.roomId,
    });
    setPresetVersion(version);
  }, [setFocusedRoomId, setPresetVersion]);

  return { cleanRef, override, snapVersion, prepare, end };
}
