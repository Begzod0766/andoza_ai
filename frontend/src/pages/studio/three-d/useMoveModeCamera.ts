import { useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type * as THREE from "three";
import type { Room } from "@/lib/api";
import { flatBounds } from "@/lib/flatBoxes";
import { topDownFraming } from "@/lib/moveModeLayout";
import { fitRoomDistance } from "@/lib/orbitZoom";
import type { RoomBox } from "@/lib/slideRoom";
import { CAMERA_FOV } from "./constants";
import type { useCameraGoal } from "./useCameraGoal";
import type { TourPoseOverride } from "./useTourCamera";

/**
 * Where CameraAnimator should take the camera, the «move rooms» mode's view from above included;
 * out of the mode it is useCameraGoal's answer. Split out of ThreeDCanvasScene.tsx, which calls
 * this right after useCameraGoal, outside the Canvas.
 */
export function useMoveModeCamera({ room, H, moveMode, flatBoxes, flatBoxesRef, cameraRef, controlsRef, framedCam, framedGoal, viewAspect, focusedRoomId, setFocusedRoomId, poseOverride, presetVersion }: {
  room: Room;
  H: number;
  moveMode: boolean;
  flatBoxes: RoomBox[];
  /** `flatBoxes` as of the last render: read, not depended on. */
  flatBoxesRef: MutableRefObject<RoomBox[]>;
  cameraRef: MutableRefObject<THREE.Camera | null>;
  controlsRef: MutableRefObject<OrbitControlsImpl | null>;
  framedCam: { position: [number, number, number]; target: [number, number, number] };
  framedGoal: ReturnType<typeof useCameraGoal>;
  /** The canvas's width / height. */
  viewAspect: number;
  focusedRoomId: string | null;
  setFocusedRoomId: Dispatch<SetStateAction<string | null>>;
  poseOverride?: TourPoseOverride | null;
  presetVersion: number;
}): ReturnType<typeof useCameraGoal> {
  // Move-rooms mode is worked from above (prod QA 2026-12-03): turning it on
  // lets go of the focus and glides the camera to a top-down view of every
  // room — from wherever it was, a room's inside included; «Tayyor» brings the
  // focus and the camera back to where they were. The way back holds only
  // until the next framing request (a focus tap, a recentre, a wall chip).
  type Pose = { position: [number, number, number]; target: [number, number, number] };
  const [moveStart, setMoveStart] = useState<Pose | null>(null);
  const [returnCam, setReturnCam] = useState<(Pose & { focused: string | null; roomId: string; version: number }) | null>(null);
  const beforeMoveRef = useRef<{ pose: Pose; focused: string | null } | null>(null);
  useEffect(() => {
    if (moveMode) {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      const pose: Pose = camera && controls
        ? { position: camera.position.toArray() as Pose['position'], target: controls.target.toArray() as Pose['target'] }
        : framedCam;
      beforeMoveRef.current = { pose, focused: focusedRoomId };
      setReturnCam(null);
      setFocusedRoomId(null);
      setMoveStart(pose);
    } else {
      setMoveStart(null);
      const before = beforeMoveRef.current;
      beforeMoveRef.current = null;
      if (!before) return;
      setFocusedRoomId(before.focused);
      setReturnCam({ ...before.pose, focused: before.focused, roomId: room.id, version: framedGoal.version });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- on the mode's own switch only
  }, [moveMode]);
  // Refit on rotation or a late sibling list. Keep the original pose for
  // Done, and leave the user's orbit alone during individual room drags.
  const boxCount = flatBoxes.length;
  const moveCam = useMemo(() => {
    if (!moveStart) return null;
    const boxes = flatBoxesRef.current;
    return topDownFraming(boxes, moveStart, {
      heightM: H, fovDeg: CAMERA_FOV, aspect: viewAspect,
      maxDistance: fitRoomDistance({ ...flatBounds(boxes), H }, CAMERA_FOV, viewAspect),
    });
  }, [moveStart, H, viewAspect, boxCount]);
  const returnLive = !moveMode && returnCam && returnCam.focused === focusedRoomId
    && returnCam.roomId === room.id && returnCam.version === framedGoal.version;
  const cameraGoal = poseOverride && poseOverride.version === presetVersion
    ? { position: poseOverride.position, target: poseOverride.target, version: framedGoal.version }
    : moveMode && moveCam ? { position: moveCam.position, target: moveCam.target, version: framedGoal.version }
    : returnLive ? { position: returnCam.position, target: returnCam.target, version: framedGoal.version }
    : framedGoal;
  return cameraGoal;
}
