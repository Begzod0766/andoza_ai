import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Room } from "@/lib/api";
import { shouldShowTapHint } from "@/components/studio/TapHint";
import type { PhaseKey } from "@/lib/phases";
import type { ViewStage } from "@/lib/stageView";
import { isStudioTourDone, type StudioTourStepId } from "@/lib/studioTour";
import { useRoomMoveStore } from "@/store/roomMoveStore";
import { useViewLockStore } from "@/store/viewLockStore";
import type { useSurfaceRadialMenu } from "./useSurfaceRadialMenu";
import { studioTourReady, usePendingPracticeCleanup, useStudioTourWiring, useWaitOver } from "./useStudioTourWiring";

type RadialMenu = ReturnType<typeof useSurfaceRadialMenu>;

/** How long the tour waits for the furniture catalog (or the scene's first frame) before opening without it. */
const CATALOG_WAIT_MS = 8_000;

/**
 * ThreeDPage's side of the Studio tour: when it may open, what it puts away and gives back, and what
 * the page hides on its steps. Split out of ThreeDPage.tsx — see that file's header comment for the full picture.
 */
export function useStudioPageTour(deps: {
  room: Room;
  roomReady: boolean;
  studioTourActive: boolean;
  studioTourStep: StudioTourStepId | null;
  setStudioTourReady?: (ready: boolean) => void;
  panorama: boolean;
  cameraStation: number | null;
  planShown: boolean;
  catalogQuerySettled: boolean;
  scanHoldsTour: boolean;
  viewLocked: boolean;
  tapHintSeen: boolean;
  markTapHintSeen: () => void;
  viewStage: ViewStage;
  setViewStage: (stage: ViewStage) => void;
  activePhase: PhaseKey;
  setActivePhase: (phase: PhaseKey) => void;
  radial: RadialMenu["radial"];
  closeRadial: RadialMenu["closeRadial"];
  disarmOpening: RadialMenu["disarmOpening"];
  clearAllSelections: () => void;
  setSelectedWall: (id: string | null) => void;
  setCameraListOpen: (open: boolean) => void;
  endTourCamera: () => void;
}) {
  const {
    room, roomReady, studioTourActive, studioTourStep, setStudioTourReady, panorama, cameraStation, planShown,
    catalogQuerySettled, scanHoldsTour, viewLocked, tapHintSeen, markTapHintSeen, viewStage, setViewStage,
    activePhase, setActivePhase, radial, closeRadial, disarmOpening, clearAllSelections, setSelectedWall,
    setCameraListOpen, endTourCamera,
  } = deps;

  // The Studio tour (StudioPage owns it) runs over the live editing view on a phone — lock or
  // no lock — and finds nothing stranded on screen when it starts. TapHint says what its first
  // step says, so it is folded in: hidden until the tour is done, and seen when it ends.
  // A catalog that never answers must not hold the tour (or its "?" replay) back for good: it
  // counts as settled CATALOG_WAIT_MS after the view first became ready for the tour.
  const tourViewReady = studioTourReady({ panorama, cameraStation, planShown });
  const catalogWaitOver = useWaitOver(tourViewReady, catalogQuerySettled, CATALOG_WAIT_MS);
  // Nor does the tour open over a blank canvas: it waits for the scene's first frame with the
  // room in it — or, if WebGL never draws one, the same wait from the view being ready.
  // Per room: the page stays mounted across a room switch, and a "?" replay must not open
  // before the new room's first frame. A new callback makes the scene report its next frame.
  const [sceneDrawnFor, setSceneDrawnFor] = useState<string | null>(null);
  const sceneDrawn = sceneDrawnFor === room.id;
  const onSceneDrawn = useCallback(() => setSceneDrawnFor(room.id), [room.id]);
  const sceneWaitOver = useWaitOver(tourViewReady, sceneDrawn, CATALOG_WAIT_MS);
  // The lock makes the scene answer no tap, and the tour's first step is a tap on a wall: with it on,
  // the tour stood on step 1 for good (phone QA #441). The lock only freezes editing and the tour is
  // about editing, so it is lifted while the tour runs and put back after — unless the tour's own
  // lock step left it on.
  const tourLiftedLock = useRef(false);
  // The same, for the lock step's text: "it comes back after the guide" (spec 2026-12-02).
  const [tourHoldsLock, setTourHoldsLock] = useState(false);
  const lockTourVariant = studioTourActive && tourHoldsLock ? "restored" : undefined;
  useStudioTourWiring({
    active: studioTourActive,
    ready: tourViewReady && (catalogQuerySettled || catalogWaitOver) && (sceneDrawn || sceneWaitOver) && !scanHoldsTour,
    setReady: setStudioTourReady,
    onStart: () => {
      closeRadial(); clearAllSelections(); disarmOpening(); setSelectedWall(null); setCameraListOpen(false);
      const lock = useViewLockStore.getState();
      tourLiftedLock.current = lock.locked;
      setTourHoldsLock(lock.locked);
      if (lock.locked) lock.toggle();
      // Moving rooms is a mode with its bar over the top row: put down (it changes nothing by itself).
      useRoomMoveStore.getState().set(false);
    },
    // The wall picked on the first step goes when the tour does (the spec closes it at the end).
    onEnd: () => {
      setSelectedWall(null); clearAllSelections(); markTapHintSeen();
      const lock = useViewLockStore.getState();
      if (tourLiftedLock.current && !lock.locked) lock.toggle();
      tourLiftedLock.current = false;
      setTourHoldsLock(false);
      endTourCamera();
    },
    // The stage and panel the tour opened on come back when it ends (or before its practice question).
    view: { roomId: room.id, viewStage, activePhase },
    restoreView: (v) => {
      if (v.roomId !== room.id) return;
      setViewStage(v.viewStage);
      setActivePhase(v.activePhase);
    },
  });
  // While the tour is on, a tap on a surface only does its step: the ring it opens (the group's
  // click runs after the wall's own, focusSurface) is put away again before it paints. Not on the
  // furniture step, which is done on the floor's ring: «Polni bosing → Mebel» (2026-12-02, the corner
  // menu it used is gone from the phone).
  const tourKeepsRing = studioTourStep === "furniture";
  useLayoutEffect(() => {
    if (studioTourActive && !tourKeepsRing && radial) { closeRadial(); disarmOpening(); }
  }, [studioTourActive, tourKeepsRing, radial]); // eslint-disable-line react-hooks/exhaustive-deps
  // The wall picked on the "tap a wall" step stays lit while its ✓ shows, and is let go once
  // the tour moves on: it is practice, not a choice the later steps act on.
  const prevTourStep = useRef(studioTourStep);
  useEffect(() => {
    const was = prevTourStep.current;
    prevTourStep.current = studioTourStep;
    if (was === "surface" && studioTourStep !== "surface" && studioTourActive) {
      setSelectedWall(null);
      clearAllSelections();
    }
  }, [studioTourStep, studioTourActive]); // eslint-disable-line react-hooks/exhaustive-deps
  // On the "tap a wall" step only the 3D itself is there to tap: the buttons over it go. On the
  // furniture step too: its hole is the 3D (the floor is tapped), which would leave them tappable.
  const tourHidesFloating = studioTourStep === "surface" || studioTourStep === "furniture";
  // A tour cut off last time left practice furniture in this room: out it goes once the room is in.
  usePendingPracticeCleanup({ roomId: room.id, roomReady, tourActive: studioTourActive });
  const tapHintShown = shouldShowTapHint({ seen: tapHintSeen, locked: viewLocked })
    && !studioTourActive && isStudioTourDone();

  return { sceneDrawn, onSceneDrawn, lockTourVariant, tourHidesFloating, tapHintShown };
}
