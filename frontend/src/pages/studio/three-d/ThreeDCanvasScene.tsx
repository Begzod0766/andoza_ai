import { RoomShadowShell } from "@/features/studio/shadowShell";
import { roomExtents } from "@/lib/roomDims";
import { siblingLodTier } from "@/lib/siblingRoomView";
import { nextQualityLevel } from "./studioQuality";
import i18n from "@/i18n";
import { useRoomStages } from "@/features/studio/useStageView";
import { drawnAt, type ItemStage } from "@/lib/stageView";
import { effectiveDesignState } from "@/lib/existingFinish";
import { Suspense, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { updateRoom } from "@/lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { useViewLockStore } from "@/store/viewLockStore";
import { shiftedPose } from "@/lib/roomSwitch";
import { CameraRefBridge, CutOutline, DoorDimensions, GapField, PolygonGhost, ResizeGhost, ResizeHandles, RoomMoveArrows, RoomMoveInput, handlePoints, type WallHandle } from "./RoomSlide";
import { formatDecimal } from "@/lib/utils";
import { edgeSweep, facingGap, isRectilinear, moveEdge, outwardNormal, polygonCentre, type EdgeMove } from "@/lib/resizePolygon";
import { keepContentInPlace, type RoomThings } from "@/lib/keepContent";
import { clipRoom, outlineOf, type RoomContent } from "@/lib/clipRoom";
import { showToast } from "@/components/ui/Toast";
import { flatBoxOf, flatBounds, flatOutlineOf, overlappingRooms } from "@/lib/flatBoxes";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { isResizable, minSizeMm, resizeBox, resizeGeometry, sideWallShiftMm, type Side } from "@/lib/resizeRoom";
import { storeGeometryToApiGeometry } from "@/lib/apiRoomGeometry";
import { partitionDoorSpans } from "@/lib/partitionDoors";
import { partsOf, slideAxisAgainst, slideTo, type RoomBox } from "@/lib/slideRoom";
import { moveAlong, nearestNeighbour } from "@/lib/moveRoom";
import { useRoomMoveStore } from "@/store/roomMoveStore";
import { chipOffset, gapFieldAcross, moveModeHandles, topDownFraming } from "@/lib/moveModeLayout";
import { FocusFade } from "@/features/studio/diorama";
import { focusFraming } from "@/lib/focusFraming";
import { RoomSwitchCamera } from "./RoomSwitchCamera";
import { OpeningLeaves } from "@/components/studio/DoorLeaves";
import { ViewLockGate } from "./ViewLockGate";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  OrbitControls,
  PerformanceMonitor,
  AdaptiveDpr,
  AdaptiveEvents,
  Grid,
} from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { MultiTouchPan } from "./MultiTouchPan";
import * as THREE from "three";
import type { Room } from "@/lib/api";
import { roomShownName } from "@/lib/roomList";
import { useRoomStore, type DesignState, type RoomGeometry, type WallElement } from "@/store/roomStore";
import type { SunState } from "@/lib/sunPosition";
import type { SelectedPart, ToolMode } from "@/features/studio/StudioFurniture";
import { DraggableFurnitureModels } from "@/features/studio/StudioFurniture";
import { type CutawayMode } from "@/features/studio/diorama";
import { ReleaseGLOnUnmount, CanvasErrorBoundary } from "@/features/studio/glcleanup";
import { WallOpenings, type OpeningSel } from "@/components/studio/WallOpenings";
import type { RadialSurface } from "@/components/studio/SurfaceRadialMenu";
import { computeAbsolutePositions, computeOccupiedSides, placedSiblingRooms } from "./helpers";
import { flatRenderPlan } from "@/lib/flatOpenings";
import { QiblaMarker } from "./QiblaMarker";
import { RoomScanReference, type ScanSwapRequest } from "./RoomScanOverlay";
import { ScanEquipment3D } from "./ScanEquipment3D";
import { DraggableLightModels } from "./LightingComponents";
import { DraggableElectricalModels } from "./ElectricalComponents";
import { PlumbingPoints3D } from "./PlumbingPoints3D";
import { pipeSpotAt, type PipeSel } from "@/features/studio/pipeSelection";
import { eventsWithoutDblClick } from "./canvasEvents";
import { tapNote } from "@/lib/tapDebug";
import { TowelRails3D } from "./TowelRails3D";
import { Radiators3D } from "./Radiators3D";
import { Backsplashes3D } from "./Backsplashes3D";
import { Riser3D } from "./Riser3D";
import { Washers3D } from "./Washers3D";
import type { FixtureSel } from "@/features/studio/fixtureSelection";
import { VentFan3D } from "./VentFan3D";
import { BathroomBoxes3D } from "./BathroomBoxes3D";
import { ShowerScreens3D } from "./ShowerScreens3D";
import { FloorDrains3D } from "./FloorDrains3D";
import { AddRoomButtons, SiblingRooms, OpeningLayer, ActiveRoomFocusButton, RoomChipDeclutter } from "./SiblingRoomLayout";
import { RealismEffects, SceneLighting, MoonriseSky, SUN_INTENSITY } from "./SceneEnvironment";
import { MOONRISE_FOG_COLOR } from "@/lib/moonriseSky";
import { STUDIO_TONE_MAPPING, STUDIO_TONE_MAPPING_EXPOSURE } from "@/lib/studioToneMapping";
import { STUDIO_DAYLIGHT_GAIN, ROOM_DAYLIGHT_LAMP_GAIN } from "@/lib/roomLightRig";
import { LampGainContext } from "./lampGain";
import { skyPinnedSun } from "@/lib/skyPinnedSun";
import { TourHandAnchors, type TourHandAnchorRefs } from "./TourHandAnchors";
import { DoubleClickFocus, KeepAutoClear, DevSceneHandle, CameraAnimator, ProportionalPinch, ViewMovedWatcher } from "./CameraControls";
import { FreeViewCapture } from "./FreeViewCapture";
import { WallsBehindCamera } from "./useWallsBehindCamera";
import { Panorama360 } from "./Panorama360";
import { RoomCameras } from "./RoomCameras";
import type { RenderAspect } from "@/lib/roomCameras";
import { PanoramaSnap } from "./PanoramaSnap";
import { SwapButtons, RoomScene } from "./RoomShell";
import type { RoomSide } from "./constants";
import { applyUniformZoom, fitRoomDistance, roomFogRange } from "@/lib/orbitZoom";
import { isRoomVisible, toggleRoomFocus, siblingMarkTap } from "@/lib/roomFocus";
import { useWallFocusStore } from "@/store/wallFocusStore";
import { useCameraGoal } from "./useCameraGoal";
import type { TourCleanPose, TourPoseOverride } from "./useTourCamera";
import { showsEditingCorners } from "./cameraViewChrome";
import { PhoneFraming } from "./PhoneFraming";
import { FlatOverlapHint } from "./FlatOverlapHint";
import { SceneLoadingOverlay } from "./SceneLoadingOverlay";

/**
 * Vertical field of view, degrees.
 *
 * 45 was too tight to see a room from inside it — the user asked for the view
 * a 0.6x zoom gives, and a zoom factor is a ratio of tangents:
 * 2 * atan(tan(45/2) / 0.6) = 68. Wide enough to take in a wall and both its
 * corners from across a small room, without the bulge a phone-camera 90 has.
 */
const CAMERA_FOV = 68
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
function OrbitZoomLimit({ controlsRef, W, D, H }: {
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

/** Reports the canvas's width / height (two decimals, so a resize settles) to the scene that renders the Canvas. */
function ViewAspect({ onChange }: { onChange: (aspect: number) => void }) {
  const { size } = useThree()
  const aspect = Math.round((size.width / Math.max(size.height, 1)) * 100) / 100
  useEffect(() => { onChange(aspect) }, [aspect, onChange])
  return null
}

/** Why a wall stopped growing into a neighbour, said at the wall. */
const BLOCKED_SAYS = {
  opening: 'studio.three_d.blocked_opening',
  split: 'studio.three_d.blocked_split',
  hole: 'studio.three_d.blocked_hole',
  gone: 'studio.three_d.blocked_gone',
  shape: 'studio.three_d.blocked_shape',
} as const;
const blockedSays = (reason: string): string =>
  reason in BLOCKED_SAYS ? i18n.t(BLOCKED_SAYS[reason as keyof typeof BLOCKED_SAYS]) : reason;

/** What a cut carries besides its geometry — store field names, the same
 *  in a saved state blob. */
type CutExtras = Pick<RoomContent, 'furniture' | 'lights' | 'electricals' | 'designState'>;
/** A room cut where the selected room grows into it (lib/clipRoom). */
type RoomCut = { id: string; from: { x: number; z: number }; content: RoomContent };

/** Calls `onDrawn` once, on the first frame it is rendered in — and again on the next frame
 *  after `onDrawn` changes (the page hands a new one for another room). */
function FirstFrame({ onDrawn }: { onDrawn?: () => void }) {
  const done = useRef(false);
  useEffect(() => { done.current = false; }, [onDrawn]);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    onDrawn?.();
  });
  return null;
}

/**
 * The 3D studio's R3F <Canvas> tree: lighting/environment, the room shell
 * (walls/floor/ceiling), every draggable overlay layer (furniture, lights,
 * electrical, openings, scan reference, sibling rooms), camera controls, and
 * postprocessing. Split out of ThreeDPage.tsx — see that file's header
 * comment for the full picture.
 */
export function ThreeDCanvasScene({
  glAttempt, setGlAttempt,
  initCam, dpr, glCanvasRef, onPointerMissed,
  topView, sceneLightOn, sun, W, D, H, highQuality3d,
  room, geometry, designState,
  showContactShadows, useComposer, lightsOn, cutaway,
  selectedWall, focusSurface, holdBind, panorama, onPanoramaCaptured,
  cameraStation, cameraAspect, onViewCaptured, armedOpeningId, onArmOpening, onOpenOpeningSheet,
  selOpening, selectOpening, updateElement, removeElement,
  controlsRef, tourCleanRef, poseOverride, tourSnapVersion, tourActive = false, tourHandAnchors,
  addingRoom, handleAddRoom, aptRooms, activeLayoutPos,
  handleDeleteSibling, handleDeleteActiveRoom, onSwitchRoom, onSaveRoom, focusedRoomId, setFocusedRoomId,
  toolMode, selectedFurId, selectFurniture, onReplaceOwned, selectedPart, selectFurniturePart, onSelectFixture, onSelectPipe, onOpenPipes,
  showScan, showQibla, replacedGhosts, setScanSwap,
  plumbingTarget, selectPlumbingTarget, selectedDoorId, selectDoor,
  selectedLightId, selectLight,
  topMinDist, maxPolarAngle,
  cam, presetVersion, setPresetVersion,
  setDeclineCount, onSceneDrawn, sceneDrawn = true, paused = false,
}: {
  /** The estimate is open over the studio (lib/smetaOverlay): the scene stays mounted but draws
   *  no frames until it is shown again. */
  paused?: boolean;
  glAttempt: number;
  setGlAttempt: Dispatch<SetStateAction<number>>;
  initCam: { position: [number, number, number]; target: [number, number, number] };
  dpr: number | [number, number];
  glCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  onPointerMissed: () => void;
  topView: boolean;
  sceneLightOn: boolean;
  sun: SunState;
  W: number; D: number; H: number;
  highQuality3d: boolean;
  room: Room;
  geometry: RoomGeometry;
  designState: DesignState;
  showContactShadows: boolean;
  useComposer: boolean;
  lightsOn: boolean;
  cutaway: CutawayMode;
  selectedWall: string | null;
  focusSurface: (id: string) => void;
  holdBind: (surface: RadialSurface, wallId?: string, elId?: string) => Record<string, unknown>;
  /** The 360 camera: standing in the middle of the room, turning on the spot. */
  panorama: boolean;
  onPanoramaCaptured: (canvas: HTMLCanvasElement) => void;
  /** Which of the four fixed render cameras the user is standing at, 1-based,
   *  or null when they are not at one. */
  cameraStation: number | null;
  cameraAspect: RenderAspect;
  /** `free`: a still of the view on screen (6b) rather than a corner camera's. */
  onViewCaptured: (canvas: HTMLCanvasElement, aspect: RenderAspect, free?: boolean) => void;
  /** The opening a double tap has armed for dragging, if any. */
  armedOpeningId?: string | null;
  /** Arms an opening for dragging — the hold menu's "Ko'chirish". */
  onArmOpening?: (wallId: string, elId: string) => void;
  /** A held door or window opens its own bottom sheet (OpeningSheet). */
  onOpenOpeningSheet?: (sel: OpeningSel) => void;
  selOpening: OpeningSel | null;
  selectOpening: (sel: OpeningSel | null) => void;
  updateElement: (wallId: string, elementId: string, patch: Partial<Omit<WallElement, 'id'>>) => void;
  removeElement: (wallId: string, elementId: string) => void;
  controlsRef: MutableRefObject<OrbitControlsImpl | null>;
  addingRoom: boolean;
  handleAddRoom: (side: RoomSide) => void;
  aptRooms: Room[] | undefined;
  activeLayoutPos: { x: number; z: number } | null;
  handleDeleteSibling: (id: string, name: string) => Promise<void>;
  /** Deletes the open room only (its project and other rooms stay). */
  handleDeleteActiveRoom: () => Promise<void>;
  /** Opens a tapped neighbour in place, keeping the view (lib/roomSwitch). */
  /** `tap` is replayed on the room once open; null opens it with nothing replayed (from its mark). */
  /** `keepFlat`: opened by a tap on the room itself, so the flat view stays (only the focus
   *  button shows a room alone). */
  onSwitchRoom: (roomId: string, offset: { offsetXM: number; offsetZM: number }, tap: { x: number; y: number } | null, keepFlat?: boolean) => void;
  /** Saves the open room — after sliding it along its neighbour. */
  onSaveRoom: () => Promise<void>;
  /** Which room the user is looking at alone, or null for the whole flat (ThreeDPage's useRoomFocus:
   *  the phone's room chip switches it from outside the canvas). */
  focusedRoomId: string | null;
  setFocusedRoomId: Dispatch<SetStateAction<string | null>>;
  toolMode: ToolMode;
  selectedFurId: string | null;
  selectFurniture: (id: string | null) => void;
  /** «Almashtiriladi» on an owned («Sizniki») piece's card: opens its catalog picker. */
  onReplaceOwned?: (id: string) => void;
  /** A tap on a towel rail or machine selects it, with its card (PR2; it opened the fixtures panel, #359). */
  onSelectFixture?: (sel: FixtureSel) => void;
  /** A tap on a pipe selects it (PR4). */
  onSelectPipe?: (sel: PipeSel) => void;
  /** A tap on the boxed-in riser opens the pipes panel, where it drags (#365). */
  onOpenPipes?: () => void;
  selectedPart: SelectedPart | null;
  selectFurniturePart: (part: SelectedPart | null) => void;
  showScan: boolean;
  showQibla: boolean;
  replacedGhosts: Set<number>;
  setScanSwap: Dispatch<SetStateAction<ScanSwapRequest | null>>;
  plumbingTarget?: string | null;
  selectPlumbingTarget?: (id: string) => void;
  selectedDoorId: string | null;
  selectDoor: (id: string | null) => void;
  selectedLightId: string | null;
  selectLight: (id: string | null) => void;
  cam: { position: [number, number, number]; target: [number, number, number] };
  /** Kept at the room's normal view and size, for the tour's camera check (useTourCamera). */
  tourCleanRef?: MutableRefObject<TourCleanPose | null>;
  /** A pose the tour asked to glide back to, live while its version is `presetVersion`. */
  poseOverride?: TourPoseOverride | null;
  /** The presetVersion the camera jumps to rather than glides (useTourCamera, QA #456 4a). */
  tourSnapVersion?: number | null;
  /** The Studio tour is open: its hand anchors follow the room on screen (TourHandAnchors). */
  tourActive?: boolean;
  /** The tour's hand anchors (in the page, outside the canvas) for a wall and for the floor. */
  tourHandAnchors?: TourHandAnchorRefs;
  presetVersion: number;
  setPresetVersion: Dispatch<SetStateAction<number>>;
  topMinDist: number;
  maxPolarAngle: number;
  setDeclineCount: Dispatch<SetStateAction<number>>;
  /** Called once, on the first frame drawn with the room in it (the Studio tour waits for it). */
  onSceneDrawn?: () => void;
  /** The scene has drawn its first frame with this room in it: until then the loading pill stays. */
  sceneDrawn?: boolean;
}) {
  // focusedRoomId: which room the user is looking at alone, or null for the whole flat. Held by
  // ThreeDPage (useRoomFocus), since the phone's room chip switches it too.
  // Focus is a way of looking at THIS flat from THIS room, so it must not
  // outlive the room — and it would. `/studio/:roomId` has no key on its route
  // element, so switching rooms only changes the param: React Router keeps
  // StudioPage → ThreeDPage → ThreeDCanvasScene mounted and this useState
  // survives. Focus a sibling, tap its label to open it, and you arrive in it
  // with focusedRoomId still pointing at it — every OTHER room hidden, the
  // zoom-out limit collapsed to one room so you cannot even pull back to look
  // for them. Focus the room you are IN and then add a neighbour, and you
  // arrive in the new room with the OLD one focused, which hides the new room
  // itself. Both are the "my other room disappeared" report reached a
  // different way, so the focus is dropped whenever the room changes.
  // The one exception is a link that asks for it (`?focus=1`, used right after
  // a scan), which opens that room alone.
  // (useRoomFocus sets the focus again on every room change: the room just opened, alone.)
  /**
   * "that door between should be visible in both rooms": what every room of
   * the flat draws for its openings, the active room included — one plan,
   * lib/flatOpenings. Each doorway through a shared partition is drawn once,
   * by the room that owns it, with an architrave on both faces; every other
   * room cuts its hole. Built from the store's LIVE geometry for this room, so
   * a door added, moved or deleted here shows through the neighbour at once;
   * never written back — nothing borrowed is saved, billed or editable.
   */
  const siblingsPlaced = useMemo(
    () => (aptRooms ? placedSiblingRooms(aptRooms, room.id, W, D, activeLayoutPos) : []),
    [aptRooms, room.id, W, D, activeLayoutPos],
  );
  const flatPlan = useMemo(
    () => flatRenderPlan({ id: room.id, geometry, offsetXM: 0, offsetZM: 0 }, siblingsPlaced,
      // A room hidden by focus draws nothing, so a shared doorway it owns is
      // hung by the room still on screen instead.
      { visible: (id) => isRoomVisible(focusedRoomId, id) }),
    [geometry, room.id, siblingsPlaced, focusedRoomId],
  );
  const shellGeometry = flatPlan.active.shell;
  /**
   * The stage the 3D draws (spec 2026-11-18, lib/stageView): the surfaces as they are at that stage,
   * and only the layers of that stage and the ones before it. Hidden layers are unmounted, not
   * `visible={false}`, which three's raycaster would still hit. 'full' is the design untouched.
   */
  const viewStage = useRoomStore((s) => s.viewStage);
  // The open room's kind as just picked (the store has it before the room's copy is refetched):
  // a room still called «Xona» is labelled by it in the flat view (prod QA #453).
  const activeRoomType = useRoomStore((s) => (s.roomId === room.id ? s.roomType : room.room_type ?? null));
  const roomStages = useRoomStages();
  const drawn = (item: ItemStage) => drawnAt(item, viewStage, roomStages);
  // The room's old finish («Hozirgi holat», lib/existingFinish) where no new one is picked, on top
  // of the stage look. Render-only: never written back to the store, so never saved.
  const wallIdsKey = geometry.walls.map((w) => w.id).join("|");
  const stagedDesign = useMemo(
    () => effectiveDesignState(designState, viewStage, roomStages, wallIdsKey ? wallIdsKey.split("|") : [],
      room.ceiling_height > 0 ? room.ceiling_height : undefined),
    [designState, viewStage, roomStages, wallIdsKey, room.ceiling_height],
  );
  /**
   * The camera's framing, moved onto what is being looked at: the focused
   * room, or the whole flat when nothing is focused — so the orbit pivots on
   * that, not on whichever room happens to be open (lib/focusFraming).
   * Keyed on the numbers, not the arrays: the flat's room list is refetched
   * now and then, and a fresh array with the same values would otherwise send
   * the camera flying back to the framing under the user's hands.
   */
  /** Every room's footprint in the open room's frame (it at 0, 0). */
  // A polygon room's footprint is its real outline, placed by its vertex
  // mean, with the rectangles it is made of (lib/flatBoxes).
  const flatBoxes = useMemo<RoomBox[]>(() => [
    flatBoxOf(room.id, geometry, 0, 0),
    ...siblingsPlaced.map((s) => flatBoxOf(s.id, s.geometry, s.offsetXM, s.offsetZM)),
  ], [room.id, geometry, siblingsPlaced]);
  /** Whether any two rooms' SAVED positions put them inside each other. The
   *  layout pass packs unpositioned rooms clear of each other at their real
   *  size, but a stored `layoutPos` is used as it is — it is the user's own
   *  arrangement, or one saved by an older layout that read a scanned room as
   *  4 x 3 m (QA 2026-11-05 item 9). Rather than shuffle rooms behind the
   *  user's back, the flat view says so and points at "Move rooms". */
  const roomsOverlap = useMemo(() => overlappingRooms([
    flatOutlineOf(room.id, geometry, 0, 0),
    ...siblingsPlaced.map((s) => flatOutlineOf(s.id, s.geometry, s.offsetXM, s.offsetZM)),
  ]).length > 0, [room.id, geometry, siblingsPlaced]);
  // Read, not depended on: a room slid along its neighbour changes the flat's
  // footprint, and re-framing the camera for that would yank the view away
  // from the room the user just placed. The framing follows focus and the
  // open room.
  const flatBoxesRef = useRef(flatBoxes);
  flatBoxesRef.current = flatBoxes;
  const [viewAspect, setViewAspect] = useState(1);
  const wholeFlat = focusedRoomId === null && flatBoxes.length > 1;
  const framedCamRaw = useMemo(
    () => focusFraming(cam, flatBoxesRef.current, focusedRoomId, H, { aspect: viewAspect, fovDeg: CAMERA_FOV }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cam, room.id, focusedRoomId, aptRooms ? aptRooms.length : 0, H, viewAspect],
  );

  // ── Moving rooms (lib/slideRoom, lib/moveRoom) ─────────────────────────
  /** A door's architrave, which the slide stops at (WallComponents' ARCH_W). */
  const DOOR_TRIM_M = 0.07;
  // The button beside the lock turns move mode on; a tap on a room selects it
  // (`slidingId`), and its arrow slides it along its neighbour's wall; the gap
  // across is typed. Each finished move is saved.
  const moveMode = useRoomMoveStore((st) => st.active);
  const setMoveMode = useRoomMoveStore((st) => st.set);
  // The mode's «O'lcham» tool: the wall dots, and no arrow to press by mistake.
  const resizeTool = useRoomMoveStore((st) => st.active && st.tool === 'resize');
  /** The GL attempt that threw (CanvasErrorBoundary): no first frame is coming from it. */
  const [glFailedAt, setGlFailedAt] = useState(-1);
  const [slidingId, setSlidingId] = useState<string | null>(null);
  const cameraRef = useRef<THREE.Camera | null>(null);
  /** Two fingers are down: the controls' zoomSpeed belongs to ProportionalPinch. */
  const pinchingRef = useRef(false);
  /** Where the selected room stands mid-drag (open room's frame); null when
   *  it stands where it is saved. */
  const [slideLive, setSlideLive] = useState<{ cx: number; cz: number } | null>(null);
  const dragStartRef = useRef<{ cx: number; cz: number } | null>(null);
  /** The same as `slideLive`, but current the instant a drag moves: the
   *  release can arrive before the render that would carry the last
   *  position, and a fast drag then saved nothing. */
  const slideLiveRef = useRef<{ cx: number; cz: number } | null>(null);
  const locked = useViewLockStore((st) => st.locked);
  const queryClient = useQueryClient();
  useEffect(() => { setSlidingId(null); setSlideLive(null); }, [room.id]);
  // Every room has to be on screen to be placed against the others: the
  // focus is let go and the camera goes top-down (see `moveCam` below).
  useEffect(() => { setSlidingId(null); setSlideLive(null); }, [moveMode]);
  // Moving rooms is editing; the lock puts it away.
  useEffect(() => { if (locked) setMoveMode(false); }, [locked, setMoveMode]);
  const selBox = slidingId ? flatBoxes.find((b) => b.id === slidingId) ?? null : null;
  const activeShadowOffset = slidingId === room.id && slideLive ? { x: slideLive.cx, z: slideLive.cz } : { x: 0, z: 0 };
  const shadowNeighbours = useMemo(() => {
    const heights = new Map(aptRooms?.map(({ id, ceiling_h }) => [id, ceiling_h]));
    return siblingsPlaced.flatMap((sibling) => {
      const { id, offsetXM, offsetZM } = sibling;
      if (siblingLodTier(Math.hypot(offsetXM, offsetZM), siblingsPlaced.length) === 'hidden') return [];
      const geometry = flatPlan.siblings.get(id)?.shell ?? sibling.geometry;
      const { W, D } = roomExtents(geometry);
      const height = heights.get(id);
      const live = slidingId === id ? slideLive : null;
      return [{ id, geometry, width: W, depth: D, height: height && height > 0 ? height : 2.7,
        x: live?.cx ?? offsetXM, z: live?.cz ?? offsetZM }];
    });
  }, [aptRooms, siblingsPlaced, flatPlan.siblings, slidingId, slideLive]);
  const liveBox = selBox && slideLive ? { ...selBox, ...slideLive } : selBox;
  /** The one way the selected room moves: along the wall it shares with its
   *  neighbour (the gap across it is typed). Taken from where it is saved, so
   *  it holds still through a drag. */
  const moveSlide = selBox ? slideAxisAgainst(selBox, flatBoxes) : null;
  /** The moving room's chip, stood off its arrow (which runs through the
   *  room's middle) — relative to the room's centre. */
  const chipShift = moveMode && liveBox && moveSlide ? { id: liveBox.id, ...chipOffset(liveBox, moveSlide) } : null;
  /** The doors in that partition, which the slide may not run past (trim
   *  and all) and which the dimensions measure from. */
  const moveDoors = useMemo(() => {
    if (!selBox || !moveSlide) return null;
    const placed = (id: string) => id === room.id
      ? { id: room.id, geometry, offsetXM: 0, offsetZM: 0 }
      : siblingsPlaced.find((sp) => sp.id === id);
    const me = placed(selBox.id);
    const them = placed(moveSlide.neighbour.id);
    if (!me || !them) return null;
    const spans = partitionDoorSpans(me, selBox, them, moveSlide.neighbour, moveSlide.axis);
    const c = moveSlide.axis === 'x' ? selBox.cx : selBox.cz;
    return {
      theirs: spans.theirs,
      ownRel: spans.own.map(([a, b]) => [a - c, b - c] as [number, number]),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selBox?.id, selBox?.cx, selBox?.cz, moveSlide?.neighbour.id, moveSlide?.axis, geometry, siblingsPlaced, room.id]);
  /** The selected room's wall thickness, for "touching" — what it was made
   *  with, or the default partition. */
  const wallThicknessM = (() => {
    const r = slidingId ? aptRooms?.find((x) => x.id === slidingId) : undefined;
    const mm = (r?.state as { wallThicknessMm?: number } | undefined)?.wallThicknessMm;
    return typeof mm === "number" && mm > 0 ? mm / 1000 : 0.2;
  })();

  /** Saves a move of `id` by (dx, dz), metres, in the open room's frame —
   *  and, for a resize, its new geometry with it (one save for both: the
   *  centre moves so the opposite wall can stay put). */
  /** Saves a room's new place (and shape). Resolves false only when a
   *  neighbouring room's save was refused; the open room is saved through
   *  the store and its autosave, which retries on its own. */
  const persistMove = async (id: string, dx: number, dz: number, newGeometry?: RoomGeometry, extra?: CutExtras): Promise<boolean> => {
    const abs = computeAbsolutePositions(aptRooms ?? [], room.id, W, D);
    if (id === room.id) {
      if (newGeometry) useRoomStore.getState().applyRoomShape(newGeometry, extra);
      // The flat is drawn around the open room, so moving it re-anchors
      // everything else; the camera moves with them, so the picture holds.
      const from = activeLayoutPos ?? abs.get(room.id) ?? { x: 0, z: 0 };
      useRoomStore.getState().setLayoutPos({ x: from.x + dx, z: from.z + dz });
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (camera) { const p = shiftedPose({ offsetXM: dx, offsetZM: dz }, camera.position); camera.position.set(p.x, p.y, p.z); }
      if (controls) { const t = shiftedPose({ offsetXM: dx, offsetZM: dz }, controls.target); controls.target.set(t.x, t.y, t.z); controls.update(); }
      try { await onSaveRoom(); } catch { /* kept in the store; saved with the next save */ }
      return true;
    }
    const r = aptRooms?.find((x) => x.id === id);
    const from = abs.get(id);
    if (!r || !from) return false;
    const layoutPos = { x: from.x + dx, z: from.z + dz };
    // The whole state goes back: the server replaces it wholesale. A state
    // that carries its own copy of the geometry gets the new one too, or a
    // reload could read the old size back from it.
    const prevState = (r as { state?: Record<string, unknown> }).state ?? {};
    const state = {
      ...prevState,
      ...(extra ?? {}),
      layoutPos,
      ...(newGeometry && prevState.geometry ? { geometry: newGeometry } : {}),
    };
    const apiGeometry = newGeometry ? storeGeometryToApiGeometry(newGeometry) : undefined;
    queryClient.setQueryData<Room[]>(["apt-rooms", room.apartment_id], (list) =>
      list?.map((x) => (x.id === id ? ({ ...x, state, ...(apiGeometry ? { geometry: apiGeometry } : {}) } as Room) : x)));
    try {
      // Guarded by the copy the state was built from: written over a neighbour
      // changed elsewhere since, it would put that older state back (409 →
      // the catch below shows the server's copy again).
      await updateRoom(id, {
        state, ...(apiGeometry ? { geometry: apiGeometry } : {}),
        ...(r.updated_at ? { expected_updated_at: r.updated_at } : {}),
      });
      return true;
    } catch {
      // The server keeps what it had: show that again, not the refused shape.
      void queryClient.invalidateQueries({ queryKey: ["apt-rooms", room.apartment_id] });
      return false;
    }
  };
  /** Puts the selected room at `to` for good: saved. */
  const commitTo = (to: { cx: number; cz: number } | null) => {
    setSlideLive(null);
    if (!selBox || !to) return;
    const dx = to.cx - selBox.cx, dz = to.cz - selBox.cz;
    if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) return;
    void persistMove(selBox.id, dx, dz);
  };
  // ── Resizing the selected room by its walls (lib/resizeRoom) ───────────
  /** The selected room's geometry, in store form. */
  const selGeometry = !selBox ? null
    : selBox.id === room.id ? geometry
    : siblingsPlaced.find((sp) => sp.id === selBox.id)?.geometry ?? null;
  /** A rectangle resizes by its four sides; a right-angled polygon (an L,
   *  a notched room) by any of its walls (lib/resizePolygon). */
  const resizable = !!selGeometry && isResizable(selGeometry);
  const polyResizable = !!selGeometry && !resizable && isRectilinear(selGeometry);
  /** Where the selected room's origin stands in the flat. */
  const selOrigin = !selBox ? { x: 0, z: 0 }
    : selBox.id === room.id ? { x: 0, z: 0 }
    : (() => { const sp = siblingsPlaced.find((x) => x.id === selBox.id); return sp ? { x: sp.offsetXM, z: sp.offsetZM } : { x: 0, z: 0 }; })();
  /** A polygon room's outline in the flat. */
  const polyWorld = (g: RoomGeometry, origin: { x: number; z: number }): [number, number][] => {
    const m = polygonCentre(g);
    return (g.vertices ?? []).map(([x, z]) => [origin.x + (x - m.x) / 1000, origin.z + (z - m.z) / 1000]);
  };
  /** Things in the selected room, which a resize keeps where they are. */
  const thingsOf = (id: string): RoomThings => {
    const c = contentOf(id);
    return c ? { furniture: c.furniture, lights: c.lights, electricals: c.electricals } : {};
  };
  const selHeight = !selBox || selBox.id === room.id ? H
    : (aptRooms?.find((x) => x.id === selBox.id)?.ceiling_h ?? H);
  type ResizeLive = { side: Side; box: RoomBox; cuts: RoomCut[]; blocked?: string; poly?: { edge: number; move: EdgeMove } };
  const [resizeLive, setResizeLive] = useState<ResizeLive | null>(null);
  const resizeLiveRef = useRef<ResizeLive | null>(null);
  const confirm = useConfirm();
  /** A room's own content, for cutting it (lib/clipRoom). */
  const contentOf = (id: string): RoomContent | null => {
    if (id === room.id) {
      const st = useRoomStore.getState();
      return { geometry, centre: { x: 0, z: 0 }, furniture: st.furniture, lights: st.lights, electricals: st.electricals, designState: st.designState };
    }
    const sp = siblingsPlaced.find((x) => x.id === id);
    const r = aptRooms?.find((x) => x.id === id);
    if (!sp || !r) return null;
    const st = (r.state ?? {}) as Partial<CutExtras>;
    return { geometry: sp.geometry, centre: { x: sp.offsetXM, z: sp.offsetZM }, furniture: st.furniture, lights: st.lights, electricals: st.electricals, designState: st.designState };
  };
  /** A rectangle, or a right-angled polygon — one already cut into an L by
   *  an earlier push, so the next push goes on into it (lib/clipRoom). */
  const cuttable = (id: string) => {
    const c = id === selBox?.id ? null : contentOf(id);
    return !!c && (isResizable(c.geometry) || isRectilinear(c.geometry));
  };
  /**
   * The rooms the selected room cuts at `box`, each keeping the offset it
   * had from it (its gap, or the default partition when it was further than
   * the 500 mm limit); null when one of them cannot be cut there.
   */
  const cutsAt = (box: RoomBox): RoomCut[] | { refused: string } => {
    if (!selBox) return [];
    const out: RoomCut[] = [];
    for (const o of flatBoxes) {
      if (o.id === selBox.id || !cuttable(o.id)) continue;
      const was = nearestNeighbour(selBox, [o])?.gapM ?? Infinity;
      const g = was <= 0.5 ? was : 0.2;
      const cutter = { x0: box.cx - box.w / 2 - g, x1: box.cx + box.w / 2 + g, z0: box.cz - box.d / 2 - g, z1: box.cz + box.d / 2 + g };
      const content = contentOf(o.id);
      if (!content) continue;
      const r = clipRoom(content, cutter);
      if (r.kind === 'refused') return { refused: r.reason };
      if (r.kind === 'cut') out.push({ id: o.id, from: content.centre, content: r.content });
    }
    return out;
  };
  /** The selected room resized towards `wanted`, cutting where it may and
   *  stopping short where a cut is refused. */
  const resizeWithCuts = (side: Side, wanted: number): ResizeLive | null => {
    if (!selBox || !selGeometry) return null;
    const minM = minSizeMm(selGeometry, side) / 1000;
    const at = (e: number, snap = true) => resizeBox(selBox, side, e, flatBoxes, { minM, snap, mayCut: cuttable });
    const box = at(wanted);
    if (!box) return null;
    const first = cutsAt(box);
    if (Array.isArray(first)) return { side, box, cuts: first };
    // Back off to the furthest edge any cut there allows.
    let good = edgeOf(selBox, side), bad = edgeOf(box, side);
    for (let i = 0; i < 30; i++) {
      const mid = (good + bad) / 2;
      const b = at(mid, false);
      if (b && Array.isArray(cutsAt(b))) good = mid; else bad = mid;
    }
    const b = at(good, false);
    const there = b ? cutsAt(b) : null;
    return b ? { side, box: b, cuts: Array.isArray(there) ? there : [], blocked: blockedSays(first.refused) } : null;
  };
  useEffect(() => { setResizeLive(null); resizeLiveRef.current = null; }, [slidingId, moveMode]);
  const edgeOf = (b: RoomBox, side: Side) =>
    side === 'B' ? b.cx + b.w / 2 : side === 'D' ? b.cx - b.w / 2 : side === 'C' ? b.cz + b.d / 2 : b.cz - b.d / 2;
  /** Puts the selected room at its new size for good: geometry and centre
   *  saved together. */
  const commitResize = async (side: Side, box: RoomBox | null, cuts: RoomCut[] = []) => {
    setResizeLive(null);
    if (!selBox || !selGeometry || !box) return;
    if (cuts.length) {
      const ok = await confirm({
        title: i18n.t('studio.three_d.qoshni_shakli_sarlavha'),
        description: i18n.t('studio.three_d.qoshni_shakli_matn'),
      });
      if (!ok) return;
    }
    const across = side === 'B' || side === 'D';
    const sizeMm = Math.round((across ? box.w : box.d) * 1000);
    if (Math.abs(sizeMm - (across ? selBox.w : selBox.d) * 1000) < 1) return;
    const { geometry: next, shiftM } = resizeGeometry(selGeometry, side, sizeMm);
    const before = { W: selBox.w, D: selBox.d };
    const after = { W: across ? sizeMm / 1000 : selBox.w, D: across ? selBox.d : sizeMm / 1000 };
    const delta = sizeMm - (across ? selBox.w : selBox.d) * 1000;
    // The rooms it cuts first, and the room itself only once they are all
    // saved: a refused cut used to leave the room grown into a neighbour the
    // server still had whole, the two overlapping.
    if (!(await persistCuts(cuts))) return;
    void persistMove(selBox.id, shiftM.dx, shiftM.dz, next,
      keepContentInPlace(thingsOf(selBox.id), shiftM, before, after, sideWallShiftMm(side, delta)));
  };
  /** Each room the selected one grew into, cut — its new shape, its things
   *  moved inside. */
  const persistCuts = async (cuts: RoomCut[]): Promise<boolean> => {
    const saved = await Promise.all(cuts.map((c) => {
      const { furniture, lights, electricals, designState } = c.content;
      return persistMove(c.id, c.content.centre.x - c.from.x, c.content.centre.z - c.from.z, c.content.geometry, {
        ...(furniture ? { furniture } : {}), ...(lights ? { lights } : {}),
        ...(electricals ? { electricals } : {}), ...(designState ? { designState } : {}),
      });
    }));
    if (saved.every(Boolean)) return true;
    showToast({ variant: 'error', title: i18n.t('studio.three_d.qoshni_saqlanmadi') });
    return false;
  };

  /** A polygon room's wall `edge` moved out by `deltaM`, or as far towards
   *  it as allowed: the outline valid (lib/resizePolygon), within 500 mm of
   *  the nearest room. A rectangle it reaches is cut where the wall sweeps,
   *  keeping its offset, just as a rectangle's side cuts it ("it should make
   *  a new corner in another room"); it used to stop dead at any room. A room
   *  that cannot be cut there — or is not a rectangle — stops it short. */
  const polyMove = (edge: number, deltaM: number): ResizeLive | null => {
    if (!selBox || !selGeometry) return null;
    const nrm = outwardNormal(selGeometry, edge);
    const world = polyWorld(selGeometry, selOrigin);
    const others = flatBoxes.filter((b) => b.id !== selBox.id);
    // The gap a neighbour keeps from the wall: the one between the two walls
    // in front of it, so it stays as it was and moves with them ("the gap
    // should stay between walls and move with two walls"); for a room not in
    // front of the wall, its nearest gap to the room. Over the 500 mm limit,
    // the default partition (as cutsAt does).
    const padOf = (o: RoomBox) => {
      // Against the parts of it that face the wall: a room already cut has
      // its facing wall at the notch, not at the edge of its outer box.
      const gaps = partsOf(o)
        .map((q) => facingGap(world, edge, nrm, { x0: q.cx - q.w / 2, x1: q.cx + q.w / 2, z0: q.cz - q.d / 2, z1: q.cz + q.d / 2 }))
        .filter((x): x is number => x !== null);
      const facing = gaps.length ? Math.min(...gaps) : null;
      const was = facing ?? nearestNeighbour(selBox, [o])?.gapM ?? Infinity;
      return was <= 0.5 ? was : 0.2;
    };
    const overlaps = (a: RoomBox, o: RoomBox) => partsOf(a).some((p) => partsOf(o).some((q) =>
      Math.min(p.cx + p.w / 2, q.cx + q.w / 2) - Math.max(p.cx - p.w / 2, q.cx - q.w / 2) > 0.01 &&
      Math.min(p.cz + p.d / 2, q.cz + q.d / 2) - Math.max(p.cz - p.d / 2, q.cz - q.d / 2) > 0.01));
    let refused: string | undefined;
    const valid = (dMm: number) => {
      refused = undefined;
      const m = moveEdge(selGeometry, edge, dMm);
      if (!m) return null;
      const box = flatBoxOf(selBox.id, m.geometry, selOrigin.x + m.shiftM.dx, selOrigin.z + m.shiftM.dz);
      const cuts: RoomCut[] = [];
      for (const o of others) {
        if (!cuttable(o.id)) {
          if (overlaps(box, o)) return null;
          continue;
        }
        const cutter = edgeSweep(world, edge, nrm, dMm / 1000, padOf(o));
        const content = cutter && contentOf(o.id);
        if (!cutter || !content) continue;
        const r = clipRoom(content, cutter);
        if (r.kind === 'refused') { refused = r.reason; return null; }
        if (r.kind === 'cut') cuts.push({ id: o.id, from: content.centre, content: r.content });
      }
      if (others.length && (nearestNeighbour(box, others)?.gapM ?? 0) > 0.5 + 1e-6) return null;
      return { box, move: m, cuts };
    };
    // Whole centimetres while dragging.
    const want = Math.round(deltaM * 100) * 10;
    let hit = valid(want);
    const blocked = hit ? undefined : refused;
    let at = want;
    if (!hit) {
      let good = 0, bad = want;
      for (let i = 0; i < 30; i++) {
        const mid = (good + bad) / 2;
        if (valid(mid)) good = mid; else bad = mid;
      }
      at = Math.round(good);
      hit = valid(at);
    }
    if (!hit || Math.abs(at) < 1) return null;
    return {
      side: 'A', box: hit.box, cuts: hit.cuts, poly: { edge, move: hit.move },
      ...(blocked ? { blocked: blockedSays(blocked) } : {}),
    };
  };
  const commitPolyResize = async (live: ResizeLive) => {
    setResizeLive(null);
    if (!selBox || !live.poly) return;
    if (live.cuts.length) {
      const ok = await confirm({
        title: i18n.t('studio.three_d.qoshni_shakli_sarlavha'),
        description: i18n.t('studio.three_d.qoshni_shakli_matn'),
      });
      if (!ok) return;
    }
    const { move } = live.poly;
    if (!(await persistCuts(live.cuts))) return;
    void persistMove(selBox.id, move.shiftM.dx, move.shiftM.dz, move.geometry,
      keepContentInPlace(thingsOf(selBox.id), move.shiftM, { W: selBox.w, D: selBox.d }, { W: live.box.w, D: live.box.d }, move.positionShiftMm));
  };
  /** The selected room's wall handles: four sides, or every wall of a
   *  right-angled polygon, each a little inside its wall's middle. */
  const wallHandles: WallHandle[] = !liveBox ? []
    : resizable ? handlePoints(liveBox).map((h) => ({ key: h.side, x: h.x, z: h.z, axis: h.side === 'B' || h.side === 'D' ? 'x' : 'z' }))
    : polyResizable && selGeometry ? polyWorld(selGeometry, selOrigin).map(([x1, z1], i, pts) => {
        const [x2, z2] = pts[(i + 1) % pts.length];
        const n = outwardNormal(selGeometry, i);
        return { key: `e${i}`, x: (x1 + x2) / 2 - n.x * 0.3, z: (z1 + z2) / 2 - n.z * 0.3, axis: n.x !== 0 ? 'x' as const : 'z' as const };
      })
    : [];

  /** An exact placement — a snap button or a typed figure — not snapped. */
  const placeAt = (axis: 'x' | 'z', wanted: number) => {
    if (!liveBox) return;
    commitTo(moveAlong(liveBox, axis, wanted, flatBoxes, { snap: false, wallThicknessM }));
  };
  /** What the zoom-out limit has to fit: the focused room, else the flat. */
  const zoomFit = useMemo(() => {
    const f = focusedRoomId ? flatBoxes.find((b) => b.id === focusedRoomId) : null;
    return f ? { W: f.w, D: f.d } : flatBounds(flatBoxes);
  }, [flatBoxes, focusedRoomId]);
  const [fogNear, fogFar] = roomFogRange({ ...zoomFit, H }, CAMERA_FOV, viewAspect, topView);
  // A wall chip pressed in the design panel turns the camera to face that wall
  // (lib/wallFraming); "Hamma devorlar" — turnTo null — gives the room's framing back.
  // A wall tapped in the view only selects it: the camera stays where the user put it.
  const resetWallFocus = useWallFocusStore((st) => st.reset);
  const setPickedView = useWallFocusStore((st) => st.setView);
  useEffect(() => { resetWallFocus(); }, [room.id, resetWallFocus]);
  const reducedMotion = useMemo(
    () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    [],
  );
  const framedCamKey = JSON.stringify(framedCamRaw);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const framedCam = useMemo(() => framedCamRaw, [framedCamKey]);
  // A wall chip press aims the camera at that wall until the next framing request
  // (useCameraGoal); a wall tapped in the view only selects it.
  const wallIds = useMemo(() => geometry.walls.map((w) => w.id), [geometry.walls]);
  const framedGoal = useCameraGoal({
    framedCam, framedKey: framedCamKey, presetVersion,
    vertices: geometry.vertices, wallIds, height: H, fovDeg: CAMERA_FOV, aspect: viewAspect,
  });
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
  useEffect(() => {
    if (tourCleanRef) tourCleanRef.current = { position: framedCam.position, target: framedCam.target, diagonal: Math.hypot(zoomFit.W, zoomFit.D, H) };
  }, [tourCleanRef, framedCam, zoomFit, H]);
  /** The room's own openings, carrying their partition marks so a shared
   *  door's leaf hangs at the end of its measured lining — the editable layer. */
  const ownOpeningGeometry = flatPlan.active.leaves[0].geometry;

  /** The surface-menu handlers for a trim run. `holdBind` is typed loosely
   *  because it is normally spread onto a <group>; here one handler is called
   *  directly, from the run's own click. */
  const trimTap = (surface: RadialSurface) =>
    holdBind(surface) as unknown as { onClick: (e: ThreeEvent<MouseEvent>) => void };

  /** A tapped door or window opens its own ring of designs, where it was
   *  tapped. Both the leaf itself and the editing layer's hit plane in front
   *  of it route here, so whichever one the ray meets first, the ring opens. */
  const openOpeningMenu = (
    kind: 'door' | 'window', wallId: string, elId: string, e: ThreeEvent<MouseEvent>,
  ) => (holdBind(kind, wallId, elId) as unknown as {
    onClick: (ev: ThreeEvent<MouseEvent>) => void
  }).onClick(e);

  return (
    <>
    <CanvasErrorBoundary
      key={glAttempt}
      onError={() => {
        setGlFailedAt(glAttempt);
        // One automatic retry with safer GL settings — pressured iGPUs
        // often accept a modest context after refusing the fancy one
        if (glAttempt === 0) setTimeout(() => setGlAttempt(1), 150);
      }}
    >
    <Canvas
      frameloop={paused ? "never" : "always"}
      shadows="soft"
      camera={{ position: initCam.position, fov: CAMERA_FOV, near: 0.1, far: 60 }}
      // Absolute, so the canvas is out of flow and its pixel width can
      // never feed back into the layout that sizes it. In flow, R3F's
      // width/height attributes act as the element's intrinsic size, and
      // the flex column then refuses to shrink past the size the canvas
      // already had — the viewport and the canvas disagree, and the
      // centred render drifts out of the visible slot on every tab switch.
      style={{
        position: "absolute", inset: 0, width: "100%", height: "100%",
        // A press held on the canvas is the app's own gesture — it brings up
        // the delete button for whatever is under the finger. Left alone, the
        // browser answers first with "Save image as… / Copy image / Inspect",
        // and on a phone a long press is the ONLY way to that menu, so it
        // fires on every single hold. These stop it being offered; the
        // handler below stops it being shown where it still is.
        // The 3D view's gestures are the app's, the labels and buttons drawn over the canvas included:
        // a pinch begun on one zoomed the whole page (mobile QA #372 5).
        touchAction: "none",
        WebkitTouchCallout: "none",
        WebkitUserSelect: "none",
        userSelect: "none",
      }}
      onContextMenu={(e) => e.preventDefault()}
      gl={{
        antialias: glAttempt === 0,
        // One pair for every Studio-like view (this, the shared room, the walkthrough):
        // Khronos PBR Neutral, so a material shows at its own colour — see
        // lib/studioToneMapping for the curve and lib/roomLightRig for the light
        // calibrated against it.
        toneMapping: STUDIO_TONE_MAPPING,
        toneMappingExposure: STUDIO_TONE_MAPPING_EXPOSURE,
        outputColorSpace: THREE.SRGBColorSpace,
        powerPreference: glAttempt === 0 ? 'high-performance' : 'default',
        // Without this, the drawing buffer can already be cleared by the
        // time the unmount-triggered toBlob() capture below runs, which
        // would silently produce a blank thumbnail instead of an error.
        preserveDrawingBuffer: true,
      }}
      onCreated={({ gl }) => { glCanvasRef.current = gl.domElement; }}
      // No `dblclick` listener: nothing here has an onDoubleClick, and one may hold iOS taps (#414 3a).
      events={eventsWithoutDblClick}
      onPointerMissed={() => { tapNote("r3f-missed", "a click hit nothing: selections cleared"); onPointerMissed(); }}
      dpr={glAttempt === 0 ? dpr : 1}
    >
      {/* The lamps wear the daylight gain beside the calibrated daylight rig and their
          full strength when they are the only light (see ./lampGain). */}
      <LampGainContext.Provider value={sceneLightOn ? ROOM_DAYLIGHT_LAMP_GAIN : 1}>
      {/* Drop resolution during interaction, restore at rest */}
      <AdaptiveDpr />
      <AdaptiveEvents />
      <KeepAutoClear />
      <DevSceneHandle />
      {/* Return the WebGL context slot immediately on tab switches */}
      <ReleaseGLOnUnmount />
      {/* Daylight's backdrop is MoonriseSky's, below — a flat colour here
          would simply paint over the sky. With the scene light switched off
          there is no daylight at all, so the dark fill still stands in for
          one. */}
      {!sceneLightOn && <color attach="background" args={["#14171F"]} />}
      {/* Fog matches the background, or distance reads as a halo against it —
          a white fog under the moonrise sky would hang a bright grey veil
          across a night room, which is why MOONRISE_FOG_COLOR is derived from
          the same horizon radiance the backdrop is drawn from rather than
          written down next to it. It relaxes in top view, where the camera
          legitimately sits far back. */}
      <fog
        attach="fog"
        args={[sceneLightOn ? MOONRISE_FOG_COLOR : "#14171F", fogNear, fogFar]}
      />

      {/* Infinite workspace grid — only shown in top-down (Yuqori) view */}
      {topView && (
        <>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.003, 0]}>
            <planeGeometry args={[200, 200]} />
            <meshBasicMaterial color="#888888" />
          </mesh>
          <Grid
            position={[0, -0.002, 0]}
            infiniteGrid
            cellSize={0.1}
            cellThickness={0.4}
            cellColor="#ffffff"
            sectionSize={1}
            sectionThickness={0.8}
            sectionColor="#ffffff"
            fadeDistance={28}
            fadeStrength={1.4}
          />
        </>
      )}

      <PerformanceMonitor
        onDecline={() => setDeclineCount(n => nextQualityLevel(n, "decline"))}
        onIncline={() => setDeclineCount(n => nextQualityLevel(n, "incline"))}
      />

      <Suspense fallback={null}>
        {sceneLightOn && (
          <>
            {/* `skyPinnedSun` is why the sun is aimed here and not in
                ThreeDPage, where the SunState is built: it must be pinned to
                the sky's own light source exactly where that sky is mounted,
                and only here. The walkthrough and the shared-room view run the
                same SceneLighting under two other HDRIs, so their suns still
                follow the clock and have to. See lib/skyPinnedSun.ts — it
                replaces the clock's sun with the one the photograph has, and
                is a one-line revert. SUN_INTENSITY is the overhead peak the
                air at the moon's altitude takes its cut from, so that knob
                still means what it says. */}
            <SceneLighting
              gain={STUDIO_DAYLIGHT_GAIN}
              width={W}
              depth={D}
              height={H}
              geometry={shellGeometry}
              highQuality={highQuality3d}
              shadowNeighbours={shadowNeighbours}
              shadowOffset={activeShadowOffset}
              sun={skyPinnedSun(sun, SUN_INTENSITY)}
            />
            {/* The user's moonrise sky, in place of the flat white backdrop
                that stood behind the room before it. It owns scene.background
                and scene.environment both, at two different exposures; the sun
                above now points at the moon in it, so the shadows agree with
                the glow the user can see through the window — and takes its
                strength and its warmth from that altitude too, because a
                photograph is one moment and a sun pinned to it cannot keep
                moving through the day. */}
            <MoonriseSky />
          </>
        )}
        {/* Scene light off: soft ambient + hemisphere fill keep the floor,
            walls and door frame readable even before any room lamp is on;
            the room's own lamps (lightsOn) still read as the dominant source */}
        {!sceneLightOn && (
          <>
            <ambientLight intensity={0.22} color="#8090B0" />
            <hemisphereLight args={["#4a5570", "#0c0e14", 0.35]} />
          </>
        )}

        <Panorama360 active={panorama} geometry={geometry} onCaptured={onPanoramaCaptured} />
        {/* The four fixed cameras, for an ordinary picture of the room rather
            than a panorama nobody can put in a quote. */}
        <RoomCameras
          station={cameraStation}
          aspect={cameraAspect}
          geometry={geometry}
          onCaptured={onViewCaptured}
        />
        {/* 6b: a still of whatever is on screen (spec 2026-12-04). */}
        <FreeViewCapture onCaptured={onViewCaptured} />
        <PanoramaSnap geometry={geometry} />
      <WallsBehindCamera geometry={geometry} W={W} D={D}>
          {(hiddenAttachments) => {
            const behind = panorama ? NO_CUTAWAY : hiddenAttachments;
            return (
            <>
        {/* No phase-forced wall material: entering Suvoq used to force
            the photo-real plaster PBR onto every wall (plasterWalls was
            `activePhase === 'suvoq'`). The default is bare plaster again,
            so that would mostly be a no-op now — but whatever a wall
            carries must stay visible through every phase until the user
            actually clicks a texture/color, so each wall simply renders
            its real covering; a 'plaster'-kind covering still gets the
            plaster PBR via WallSegment's own `covering.kind` check. */}
        {/* Camera cutaways and room focus must leave the apartment's occluders in place. */}
        <group position={[activeShadowOffset.x, 0, activeShadowOffset.z]}>
          <RoomShadowShell geometry={shellGeometry} W={W} D={D} H={H} />
        </group>
        {shadowNeighbours.map(({ id, x, z, geometry, width, depth, height }) => (
          <group key={id} position={[x, 0, z]}>
            <RoomShadowShell geometry={geometry} W={width} D={depth} H={height} />
          </group>
        ))}

        {/* The active room, faded out and then not rendered at all while
            another room is the one being looked at (FocusFade).
            
            Unmounted rather than hidden with `visible={false}`: that flag does
            NOT remove an object from raycasting — three's Raycaster tests
            `layers` and nothing else — so a hidden room stayed fully
            clickable, and a tap meant for the focused room landed on the
            invisible one in front of it. Toggling focus is a deliberate press,
            not per-frame work, so the remount costs nothing that matters (the
            GLTFs stay in drei's cache). */}
        <FocusFade show={isRoomVisible(focusedRoomId, room.id)}>
        <group position={slidingId === room.id && slideLive ? [slideLive.cx, 0, slideLive.cz] : [0, 0, 0]}>
        <RoomScene
          room={room}
          geometry={shellGeometry}
          castRoomShadow={false}
          topView={topView}
          designState={stagedDesign}
          showContactShadows={showContactShadows}
          composerActive={useComposer}
          highQuality={highQuality3d}
          lightsOn={lightsOn}
          cutaway={topView ? 'off' : cutaway}
          selectedWall={selectedWall}
          onWallClick={(id) => focusSurface(id)}
          isFloorSelected={selectedWall === 'FLOOR'}
          onFloorClick={() => focusSurface('FLOOR')}
          isCeilingSelected={selectedWall === 'CEILING'}
          onCeilingClick={() => focusSurface('CEILING')}
          isSkirtingSelected={selectedWall === 'SKIRTING'}
          // Touching a run opens its own ring of profiles where it was
          // touched, rather than sending the user to the design panel: the
          // tap already said which run is meant.
          onSkirtingClick={(e) => trimTap('skirting').onClick(e)}
          isCorniceSelected={selectedWall === 'CORNICE'}
          onCorniceClick={(e) => trimTap('cornice').onClick(e)}
          holdBind={holdBind}
          hiddenAttachments={behind}
        />
        {/* Interactive window/door editing layer (select → toolbar → drag
            with live meter labels + Canva-style snap guides). */}
        <WallOpenings
          geometry={geometry}
          W={W}
          D={D}
          H={H}
          selected={selOpening}
          onSelect={selectOpening}
          updateElement={updateElement}
          removeElement={removeElement}
          onInteracting={(active) => { if (controlsRef.current) controlsRef.current.enabled = !active; }}
          openMenu={openOpeningMenu}
          hiddenWalls={behind}
          armedId={armedOpeningId}
          onArm={onArmOpening}
          onOpenSheet={onOpenOpeningSheet}
        />
        </group>
        </FocusFade>
        {/* The active room's own focus button, floated above it like the
            siblings' — it is a room in the flat too, and isolating the one you
            are editing is the most likely thing to want. */}
        {showsEditingCorners({ panorama, cameraStation }) && aptRooms && aptRooms.length > 1 && (
          <ActiveRoomFocusButton
            H={H}
            at={[
              (slidingId === room.id && slideLive ? slideLive.cx : 0) + (chipShift?.id === room.id ? chipShift.x : 0),
              (slidingId === room.id && slideLive ? slideLive.cz : 0) + (chipShift?.id === room.id ? chipShift.z : 0),
            ]}
            focused={focusedRoomId === room.id}
            onClick={() => setFocusedRoomId(toggleRoomFocus(focusedRoomId, room.id))}
            name={focusedRoomId === null ? roomShownName(room.name, activeRoomType) : undefined}
            onDelete={() => { void handleDeleteActiveRoom(); }}
          />
        )}
        {showsEditingCorners({ panorama, cameraStation }) && aptRooms && aptRooms.length > 1 && <RoomChipDeclutter />}
        {showsEditingCorners({ panorama, cameraStation }) && <SwapButtons W={W} D={D} H={H} />}
        {topView && (
          <AddRoomButtons
            W={W} D={D} H={H} onAdd={handleAddRoom} disabled={addingRoom}
            occupiedSides={aptRooms ? computeOccupiedSides(aptRooms, room.id, W, D, activeLayoutPos) : undefined}
          />
        )}
        {/* The rest of the flat, in BOTH views. These used to be drawn only
            from the top down, so stepping into a room made every other room
            vanish — which reads exactly like the room you just left having
            been deleted, and was reported as that. Nothing was ever deleted;
            the neighbours simply were not rendered. */}
        {aptRooms && (
          <SiblingRooms
            showChips={showsEditingCorners({ panorama, cameraStation })}
            rooms={aptRooms}
            activeId={room.id}
            activeW={W}
            activeD={D}
            activePos={activeLayoutPos}
            siblingPlans={flatPlan.siblings}
            focusedRoomId={focusedRoomId}
            onToggleFocus={(id) => {
              if (siblingMarkTap(focusedRoomId, id) === 'flat') { setFocusedRoomId(null); return; }
              const sib = siblingsPlaced.find((s) => s.id === id);
              onSwitchRoom(id, { offsetXM: sib?.offsetXM ?? 0, offsetZM: sib?.offsetZM ?? 0 }, null);
            }}
            onDelete={handleDeleteSibling}
            positionOverride={slidingId && slidingId !== room.id && slideLive ? { id: slidingId, x: slideLive.cx, z: slideLive.cz } : null}
            chipShift={chipShift}
            onOpen={(id, e) => {
              const sib = siblingsPlaced.find((s) => s.id === id);
              onSwitchRoom(
                id,
                { offsetXM: sib?.offsetXM ?? 0, offsetZM: sib?.offsetZM ?? 0 },
                { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY },
                // A tap on the room opens it, and nothing more: showing it alone is its button's job.
                true,
              );
            }}
          />
        )}
        <FocusFade show={isRoomVisible(focusedRoomId, room.id)}>
        <group position={slidingId === room.id && slideLive ? [slideLive.cx, 0, slideLive.cz] : [0, 0, 0]}>
        <DraggableFurnitureModels floorShadows={!showContactShadows} controlsRef={controlsRef} roomW={W} roomD={D} toolMode={toolMode} selectedId={selectedFurId} onSelectItem={selectFurniture}
          onDelete={(id) => { useRoomStore.getState().removeFurniture(id); selectFurniture(null); }}
          selectedPart={selectedPart} onSelectPart={selectFurniturePart} onReplaceOwned={onReplaceOwned} onDeselect={() => selectFurniture(null)} />
        {/* LiDAR scan reference: GLB overlay + object ghost boxes. Gated by
            the "Skan ko'rinishi" toggle; renders nothing for manual rooms. */}
        <RoomScanReference
          roomId={room.id}
          roomScan={room.room_scan}
          geometry={geometry}
          visible={showScan}
          replaced={replacedGhosts}
          onReplace={setScanSwap}
        />
        {/* Monitors, AC, projector, whiteboard... the scan's vision call saw: owned, never priced. */}
        <ScanEquipment3D roomScan={room.room_scan} geometry={geometry} ceilingM={H} />
        <QiblaMarker W={W} D={D} visible={showQibla} />
        {drawn('montaj') && <DraggableElectricalModels controlsRef={controlsRef} W={W} D={D} hiddenWalls={behind} />}
        {drawn('montaj') && <Radiators3D hiddenWalls={behind} />}
        <PlumbingPoints3D selected={plumbingTarget} onPick={selectPlumbingTarget} controlsRef={controlsRef} hiddenWalls={behind} onPipeTap={onSelectPipe && ((_e, hit) => onSelectPipe({
          kind: hit.kind, group: hit.kind === "drain" ? "drain" : "water", at: pipeSpotAt(geometry, hit.point),
          world: [hit.point.x, hit.point.y, hit.point.z], key: hit.key,
        }))} />
        {drawn('jihozlar') && <TowelRails3D controlsRef={controlsRef} hiddenWalls={behind} onSelect={onSelectFixture} />}
        {drawn('boyoq') && <Backsplashes3D hiddenWalls={behind} />}
        <Riser3D selected={plumbingTarget} onPick={selectPlumbingTarget} controlsRef={controlsRef} hiddenWalls={behind} />
        {drawn('jihozlar') && <Washers3D controlsRef={controlsRef} hiddenWalls={behind} onSelect={onSelectFixture} />}
        {drawn('jihozlar') && <VentFan3D hiddenWalls={behind} />}
        <BathroomBoxes3D hiddenWalls={behind} onOpenRiser={onOpenPipes} />
        {drawn('jihozlar') && <ShowerScreens3D />}
        <FloorDrains3D />
        <OpeningLayer
          geometry={ownOpeningGeometry}
          W={W}
          D={D}
          cutaway={topView ? 'off' : cutaway}
          hiddenWalls={behind}
          toolMode={toolMode}
          controlsRef={controlsRef}
          selectedId={selectedDoorId}
          onSelect={selectDoor}
          // A tapped door or window opens its own ring of designs, where it
          // was tapped — the same plumbing the trim runs use.
          openMenu={openOpeningMenu}
        />
        {/* A neighbour's doorway hung from this side while focus hides the
            neighbour that owns it — scenery, the owner still edits it. */}
        {flatPlan.active.leaves.slice(1).map((layer, i) => (
          <group key={`orphan-leaves-${i}`}>
            <OpeningLeaves kind="door" geometry={layer.geometry} wallWidth={W} wallDepth={D} interactive={false} />
            <OpeningLeaves kind="window" geometry={layer.geometry} wallWidth={W} wallDepth={D} interactive={false} />
          </group>
        ))}
        </group>
        </FocusFade>
            </>
          ); }}
        </WallsBehindCamera>
        {drawn('chiroq') && <DraggableLightModels controlsRef={controlsRef} roomW={W} roomD={D} roomH={H} toolMode={toolMode} lightsOn={lightsOn} highQuality={highQuality3d} selectedId={selectedLightId} onSelect={selectLight} />}

        <RealismEffects enabled={useComposer} />

        {/* Holds the zoom-out limit at "the whole room is visible". */}
        {/* Fitted to the whole flat, not just this room — with the
            neighbours drawn, a limit that stopped at one room's edge made
            them unreachable. While one room is focused the others are hidden,
            so it goes back to fitting that room alone. */}
        {/* The lock: while it is on, nothing in the scene takes a tap. */}
        <ViewLockGate />
        <CameraRefBridge cameraRef={cameraRef} />
        {moveMode && (
          <RoomMoveInput
            rooms={flatBoxes.map((b) => (liveBox && b.id === liveBox.id ? liveBox : b))}
            selected={liveBox}
            // One thing to grab at a time (prod QA 2026-12-03: a press meant for the arrow resized
            // the room): «Siljitish» has the arrow only, «O'lcham» the wall dots only.
            axis={resizeTool ? null : moveSlide?.axis ?? null}
            handles={resizeTool ? wallHandles : moveModeHandles(true, wallHandles)}
            phone
            onResize={(key, delta) => {
              if (!selBox || !selGeometry) return;
              let live: ResizeLive | null;
              if (key.startsWith('e')) {
                // Along the wall's own outward normal.
                const edge = Number(key.slice(1));
                const n = outwardNormal(selGeometry, edge);
                live = polyMove(edge, delta * (n.x !== 0 ? n.x : n.z));
              } else {
                const side = key as Side;
                live = resizeWithCuts(side, edgeOf(selBox, side) + delta);
              }
              if (live) { resizeLiveRef.current = live; setResizeLive(live); }
            }}
            onResizeEnd={() => {
              const live = resizeLiveRef.current;
              resizeLiveRef.current = null;
              if (!live) return;
              if (live.poly) void commitPolyResize(live);
              else void commitResize(live.side, live.box, live.cuts);
            }}
            onSelect={(id) => setSlidingId(id)}
            onDrag={(delta) => {
              if (!selBox || !liveBox || !moveSlide) return;
              const start = dragStartRef.current ?? { cx: liveBox.cx, cz: liveBox.cz };
              dragStartRef.current = start;
              const next = slideTo({ ...selBox, ...start }, moveSlide, (moveSlide.axis === 'x' ? start.cx : start.cz) + delta, flatBoxes, {
                keep: moveDoors ? { fixed: moveDoors.theirs, own: moveDoors.ownRel, trimM: DOOR_TRIM_M } : undefined,
              });
              if (next) { slideLiveRef.current = next; setSlideLive(next); }
            }}
            onDragEnd={() => {
              dragStartRef.current = null;
              const to = slideLiveRef.current;
              slideLiveRef.current = null;
              commitTo(to);
            }}
          />
        )}
        {resizeTool && liveBox && (resizable || polyResizable) && (
          resizeLive?.poly && selGeometry
            ? (() => {
              const { edge, move } = resizeLive.poly;
              const pts = polyWorld(move.geometry, { x: selOrigin.x + move.shiftM.dx, z: selOrigin.z + move.shiftM.dz });
              const n = pts.length;
              const labels = [(edge - 1 + n) % n, (edge + 1) % n].map((k) => {
                const [x1, z1] = pts[k], [x2, z2] = pts[(k + 1) % n];
                return { x: (x1 + x2) / 2, z: (z1 + z2) / 2, text: `${formatDecimal(move.geometry.walls[k].length / 1000, 2)} ${i18n.t('common.m')}` };
              });
              return (
                <>
                  <PolygonGhost outline={pts} labels={labels} note={resizeLive.blocked} />
                  {resizeLive.cuts.map((c) => <CutOutline key={c.id} outline={outlineOf(c.content)} />)}
                </>
              );
            })()
            : resizeLive
            ? (
              <>
                <ResizeGhost box={resizeLive.box} side={resizeLive.side} height={selHeight} note={resizeLive.blocked} />
                {resizeLive.cuts.map((c) => <CutOutline key={c.id} outline={outlineOf(c.content)} />)}
              </>
            )
            : <ResizeHandles points={wallHandles} />
        )}
        {moveMode && !resizeTool && liveBox && moveSlide && !resizeLive && (() => {
          const axis = moveSlide.axis;
          const across = axis === 'x' ? 'z' : 'x';
          const n = moveSlide.neighbour;
          const c = axis === 'x' ? liveBox.cx : liveBox.cz;
          const len = axis === 'x' ? liveBox.w : liveBox.d;
          const mineA = across === 'x' ? liveBox.cx : liveBox.cz;
          const theirsA = across === 'x' ? n.cx : n.cz;
          const myHalf = (across === 'x' ? liveBox.w : liveBox.d) / 2;
          const theirHalf = (across === 'x' ? n.w : n.d) / 2;
          const myEdge = theirsA > mineA ? mineA + myHalf : mineA - myHalf;
          const theirEdge = theirsA > mineA ? theirsA - theirHalf : theirsA + theirHalf;
          const lineAcross = (myEdge + theirEdge) / 2;
          const gapMm = Math.round(Math.abs(theirEdge - myEdge) * 1000);
          const doors = [
            ...(moveDoors?.theirs ?? []),
            ...(moveDoors?.ownRel ?? []).map(([a, b]) => [a + c, b + c] as [number, number]),
          ];
          const mid = (Math.max(c - len / 2, axis === 'x' ? n.cx - n.w / 2 : n.cz - n.d / 2) + Math.min(c + len / 2, axis === 'x' ? n.cx + n.w / 2 : n.cz + n.d / 2)) / 2;
          // Off the shared wall, into the neighbour: clear of the arrow and the room's chip.
          const fieldAcross = gapFieldAcross(lineAcross, theirsA > mineA ? 1 : -1, theirHalf);
          const fieldAt: [number, number, number] = axis === 'x' ? [mid, H + 0.25, fieldAcross] : [fieldAcross, H + 0.25, mid];
          return (
            <>
              <RoomMoveArrows target={liveBox} axis={axis} phone />
              <DoorDimensions axis={axis} lineAcross={lineAcross} room={[c - len / 2, c + len / 2]} doors={doors} />
              <GapField
                position={fieldAt}
                gapMm={gapMm}
                onCommit={(mm) => {
                  const lenA = across === 'x' ? liveBox.w : liveBox.d;
                  const [n0, n1] = across === 'x' ? [n.cx - n.w / 2, n.cx + n.w / 2] : [n.cz - n.d / 2, n.cz + n.d / 2];
                  placeAt(across, theirsA > mineA ? n0 - mm / 1000 - lenA / 2 : n1 + mm / 1000 + lenA / 2);
                }}
              />
            </>
          );
        })()}
        {/* Keeps the view still when a tapped neighbour becomes the open room. */}
        <RoomSwitchCamera controlsRef={controlsRef} />
        {/* Fitted to what the camera orbits (lib/focusFraming): the focused
            room, or the box round the whole flat — and not a step further. */}
        <ViewAspect onChange={setViewAspect} />
        <OrbitZoomLimit
          controlsRef={controlsRef}
          W={zoomFit.W}
          D={zoomFit.D}
          H={H}
        />
        <OrbitControls
          ref={controlsRef}
          makeDefault
          // The 360 camera turns on the spot and has no pivot; an orbit rig
          // reaching for one would fight it for every drag.
          enabled={!panorama && cameraStation == null}
          target={initCam.target}
          enableDamping
          dampingFactor={0.06}
          enablePan
          panSpeed={0.9}
          screenSpacePanning
          zoomToCursor
          mouseButtons={{
            LEFT: THREE.MOUSE.ROTATE,
            MIDDLE: THREE.MOUSE.PAN,
            RIGHT: THREE.MOUSE.PAN,
          }}
          // Touch, spelled out rather than left to the library default so the
          // gesture set is readable here: one finger turns the room, two
          // pinch-zoom AND drag it (DOLLY_PAN does both at once), and three
          // drag it — that last one is MultiTouchPan below, since
          // OrbitControls itself stops at two pointers.
          touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
          // One orbit range everywhere: close enough to inspect a skirting
          // joint, far enough to pull right outside the room. Nothing has to
          // hide for that — the walls are single-sided planes and the shadow
          // shell writes no colour, so from outside you simply look in.
          minDistance={topView ? topMinDist : 0.25}
          // maxDistance is NOT set here: OrbitZoomLimit below owns it, because
          // the fit depends on the viewport as well as the room. It used to be
          // `max(W, D) * 4 + 6` — nearly 29 m for an ordinary 5.7 m room,
          // which is a postage stamp in an empty sky, and every notch past the
          // point where the room already fits spent the screen on nothing.
          maxDistance={topView ? Math.max(W, D) * 4 : undefined}
          maxPolarAngle={topView ? Math.PI * 0.3 : maxPolarAngle}
          minPolarAngle={topView ? 0 : 0.08}
          rotateSpeed={topView ? 0.6 : 0.45}
          // Neither axis is reversed any more: both were flipped once, then
          // each was flipped back in turn (2026-10-01), which lands on
          // OrbitControls' own grab-and-turn. Dragging right sends the room
          // right, dragging down tilts the view down. Nothing to pass — the
          // flags are reverseOrbit for both, or reverseHorizontalOrbit /
          // reverseVerticalOrbit for one.
          // zoomSpeed is NOT passed as a prop on purpose: it is retuned from
          // the live distance on every change (see applyUniformZoom), and a
          // prop would overwrite that on the next React render.
          onChange={(e) => applyUniformZoom(
            (e?.target ?? controlsRef.current) as unknown as { getDistance(): number; zoomSpeed: number },
            Math.max(W, D),
            pinchingRef.current,
          )}
        />
        {/* A pinch zooms 1:1 with the fingers, and from outside stops at the room (R9). */}
        <ProportionalPinch controlsRef={controlsRef} pinchingRef={pinchingRef} W={W} D={D} H={H} />
        {/* Three-finger drag pans, matching the two-finger pan's speed. */}
        <MultiTouchPan panSpeed={0.9} />

        <CameraAnimator
          position={cameraGoal.position}
          target={cameraGoal.target}
          controlsRef={controlsRef}
          version={cameraGoal.version}
          instant={reducedMotion || (tourSnapVersion != null && tourSnapVersion === presetVersion)}
        />
        {tourHandAnchors && geometry.vertices && (
          <TourHandAnchors
            active={tourActive}
            room={{ vertices: geometry.vertices, wallIds, heightM: H }}
            anchors={tourHandAnchors}
          />
        )}

        {/* Double-click to focus; empty double-click recenters the room */}
        {/* The free view: the room lower and bigger (spec 2026-12-01). */}
        <PhoneFraming active={!panorama && cameraStation == null && !topView && !wholeFlat && !moveMode} />
        <DoubleClickFocus
          controlsRef={controlsRef}
          onEmpty={() => { setPresetVersion((n) => n + 1); setPickedView("overview"); }}
          onFocus={() => setPickedView(null)}
        />
        {/* The user's own turning ends the ready view they had picked (tester item 6). */}
        <ViewMovedWatcher controlsRef={controlsRef} onMoved={() => setPickedView(null)} />
        {/* Last in the Suspense: it mounts once everything above has loaded, so its first
            frame is the first one with the room drawn. */}
        <FirstFrame onDrawn={onSceneDrawn} />
      </Suspense>
      </LampGainContext.Provider>
    </Canvas>
    </CanvasErrorBoundary>
    {/* Up until the first frame, so the router's pill flows into it with no blank gap; not over
        the boundary's «3D ochilmadi» card once WebGL has failed. */}
    <SceneLoadingOverlay drawn={sceneDrawn || glFailedAt === glAttempt} />
    {/* The Flat toggle is the ⋮ menu's «Butun kvartira» row (owner's brief 2026-12-02, «B2»). */}
    {/* Only in the flat view, where the overlap is on screen, and not while
        the rooms are being moved — the user is already doing what it asks. */}
    {aptRooms && aptRooms.length > 1 && focusedRoomId === null && roomsOverlap && !moveMode
      && showsEditingCorners({ panorama, cameraStation }) && <FlatOverlapHint />}

    </>
  );
}

// The 360 camera sees every wall, even while orbit controls are settling.
const NO_CUTAWAY: ReadonlySet<string> = new Set();
