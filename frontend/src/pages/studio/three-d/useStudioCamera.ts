import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { RENDER_ASPECTS, type RenderAspect } from "@/lib/roomCameras";
import type { ViewStage } from "@/lib/stageView";
import type { ViewChoice } from "@/lib/viewPresets";
import { useWallFocusStore } from "@/store/wallFocusStore";
import { requestFreeViewCapture } from "./FreeViewCapture";

/**
 * Where the camera stands: the 360 one, a fixed station or the free view, and the camera list that
 * picks between them. Split out of ThreeDPage.tsx — see that file's header comment for the full picture.
 */
export function useStudioCamera({ setPresetVersion, setViewStage }: {
  setPresetVersion: Dispatch<SetStateAction<number>>;
  setViewStage: (stage: ViewStage) => void;
}) {
  /** The 360 camera: standing in the middle of the room at eye height. */
  const [panorama, setPanorama] = useState(false);
  /** Which fixed render camera the user is standing at, 1-based, or null. */
  const [cameraStation, setCameraStation] = useState<number | null>(null);
  const [cameraAspect, setCameraAspect] = useState<RenderAspect>(RENDER_ASPECTS[0]);
  /** Whether the camera button has its list open. */
  const [cameraListOpen, setCameraListOpen] = useState(false);
  useEffect(() => {
    if (cameraListOpen || panorama || cameraStation != null) useWallFocusStore.getState().setHovered(null);
  }, [cameraListOpen, panorama, cameraStation]);

  /**
   * Stand at a camera — `null` for the 360 one, a number for a fixed station.
   *
   * Picking the camera already stood at steps back out to the free view, so
   * the list is also the way back; without that the only way out of a camera
   * would be to pick a different one.
   *
   * The two modes are exclusive by construction rather than by remembering to
   * clear the other: both want to own where the camera stands, and leaving one
   * set while entering the other left the 360 camera fighting a fixed station
   * for the same matrix every frame.
   */
  const enterCamera = useCallback((station: number | null) => {
    const leaving = station == null ? panorama : cameraStation === station;
    setPanorama(!leaving && station == null);
    setCameraStation(leaving || station == null ? null : station);
    setCameraListOpen(false);
  }, [panorama, cameraStation]);
  // The camera list's ready views and ⟲ (tester item 6, spec 2026-12-04 6A). A view turns the FREE
  // camera, so from a picture camera it first steps back out of it. «Umumiy» is a recentre.
  const pickedView = useWallFocusStore((st) => st.view);
  const pickView = useCallback((view: ViewChoice) => {
    setPanorama(false);
    setCameraStation(null);
    setCameraListOpen(false);
    const focus = useWallFocusStore.getState();
    if (view === "overview") { setPresetVersion((n) => n + 1); focus.setView("overview"); }
    else focus.requestView(view);
  }, []);
  const resetView = useCallback(() => {
    setPresetVersion((n) => n + 1);
    useWallFocusStore.getState().setView("overview");
  }, []);
  // 6b: a free still of what is on screen — the list closes first so the picture is of the room.
  const snapshotView = useCallback(() => {
    setCameraListOpen(false);
    requestFreeViewCapture();
  }, []);
  // The 360 panorama and the camera stations are what a render is made from: always the finished room.
  useEffect(() => {
    if (panorama || cameraStation != null) setViewStage('full');
  }, [panorama, cameraStation, setViewStage]);

  return {
    panorama, setPanorama, cameraStation, setCameraStation, cameraAspect, setCameraAspect,
    cameraListOpen, setCameraListOpen, enterCamera, pickedView, pickView, resetView, snapshotView,
  };
}
