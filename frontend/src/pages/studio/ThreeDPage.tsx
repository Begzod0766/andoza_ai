import { studioBudget } from "./three-d/studioQuality";
import { renderGroups } from "@/lib/renderGroups";
import { RoomItemPicker } from '@/features/studio/RoomItemPicker'
import { FurnitureActions } from '@/features/studio/FurnitureActions'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useDropHiddenSelection } from './three-d/useDropHiddenSelection';
import { useFixtureSelection } from "@/features/studio/fixtureSelection";
import { useScanHoldsTour } from './three-d/scanTourGate';
import { nearestWallAlong } from "@/lib/furnitureMount";
import { CameraBar } from "./three-d/CameraBar";
import { PhoneTopTools, showsResetView, useResetFitsHeader } from "./three-d/PhoneTopTools";
import { UndoRedoButtons } from "@/components/studio/UndoRedoButtons";
import { useRoomMoveStore } from "@/store/roomMoveStore";
import { nextNewRoomName } from "@/lib/defaultNames";
import { beginRoomSwitch } from "@/lib/roomSwitch";
import { useViewLockStore } from "@/store/viewLockStore";
import { createPortal } from "react-dom";
import { useOutletContext, useNavigate, useLocation } from "react-router-dom";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { wallTileCovering, type TileSize, type TileFace } from "@/lib/tileCatalog";
import { RENDER_ASPECTS, type RenderAspect } from "@/lib/roomCameras";
import { wallAnchorOf, type WallAnchor } from "@/lib/newRoomFromWall";
import { NewRoomSheet } from "@/components/studio/NewRoomSheet";
import { requestViewCapture } from "./three-d/RoomCameras";
import { requestFreeViewCapture } from "./three-d/FreeViewCapture";
import { useWallFocusStore } from "@/store/wallFocusStore";
import type { ViewChoice } from "@/lib/viewPresets";
import { plumbingDragOn, plumbingStageOn } from '@/lib/plumbingStageOn';
import { useRoomStore } from "@/store/roomStore";
import { StudioTabStrip } from "@/components/studio/StudioTabStrip";
import { PlanViewToggle } from "@/components/studio/PlanViewToggle";
import { showsEditingCorners } from "./three-d/cameraViewChrome";
import { useQiblaVisible } from "./three-d/useQiblaVisible";
import { deleteRoom, listAllCatalogFurniture, listCatalogFurniture, listRenders, pinParam } from "@/lib/api";
import type { Room } from "@/lib/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MebelPlanView } from "@/features/studio/MebelPlanView";
import type { ToolMode } from "@/features/studio/StudioFurniture";
export { FurnitureModels } from "@/features/studio/StudioFurniture";
import { type ScanSwapRequest } from "./three-d/RoomScanOverlay";
import { nanoid } from "nanoid";
import { fitDeviceHeightMm } from "@/lib/placement";
import { HoldDeleteButton } from "@/hooks/useHoldToDelete";
import { useOpeningFocus } from "./three-d/useOpeningFocus";
import { OpeningSheet } from "@/components/studio/OpeningSheet";
import { ScanReviewSheet } from "@/components/studio/ScanReviewSheet";
import { useApplyFinishAnalysis } from "@/components/studio/ScanFinishSection";
import type { OpeningSel } from "@/components/studio/WallOpenings";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { ELECTRICAL_DIMS } from "./three-d/constants";
import { clearOfOpenings } from "@/lib/electricalClearance";
import { windowSpotKey, restylesExisting, type StyledWindow } from "@/lib/windowSpot";
import { windowStyleSize } from "@/lib/windowStyles";
import { listStudioWallpapers, type Wallpaper as WallpaperEntry } from "@/lib/api";
import { resolveTargetWall } from "@/components/studio/design-panel/shared";
import { LIGHT_TYPES } from "@/lib/lightCatalog";
import type { PlacedElectrical } from "@/store/roomStore";
import * as THREE from "three";
import { roomExtents } from "@/lib/roomDims";
import { sunPosition, dayOfYear, siteOf } from "@/lib/sunPosition";
import { ChiroqPlanView } from "@/features/studio/ChiroqPlanView";
import type { LightTypeId } from "@/lib/lightCatalog";
import { initialPhaseFor, studioHopSearch, visibleStages, type PhaseKey } from "@/lib/phases";
import { forgetStudioPhase, rememberStudioPhase, useResumedStage } from "@/lib/studioResume";
import { stageAfterPlacing } from "@/lib/stageView";
import { catalogRoomType, effectiveRoomType, menuRoomType } from "@/lib/roomType";
import { type ViewPreset } from "./three-d/constants";
import { useLayoutPosBackfill } from "./three-d/useLayoutPosBackfill";
import { useTourCamera } from "./three-d/useTourCamera";
import { PlacedLights } from "./three-d/LightingComponents";
import { SceneLighting, BrandedSky } from "./three-d/SceneEnvironment";
import { RoomScene } from "./three-d/RoomShell";
import { useExclusiveSelection } from "./three-d/useExclusiveSelection";
import { useSurfaceRadialMenu } from "./three-d/useSurfaceRadialMenu";
import { buildRadialItems, type RingFixture } from "./three-d/radialMenuItems";
import { canRestoreExistingFinish } from "@/lib/existingFinish";
import type { RadialItem } from "@/components/studio/SurfaceRadialMenu";
import { mebelRingHasPieces } from "./three-d/mebelRing";
import { hangFromCeiling, hangOnWall, placeOnFloor, type MebelPick } from "@/features/studio/placeAt";
import { dragToPositionMm } from "./three-d/TowelRails3D";
import { wallWalk } from "@/lib/plumbingRuns";
import { useOpeningCreation } from "./three-d/useOpeningCreation";
import { useRoomThumbnailCapture } from "./three-d/useCanvasCapture";
import { useCanvasFraming } from "./three-d/useCanvasFraming";
import { useSmetaOverlay } from "@/lib/smetaOverlay";
import { useThreeDKeyboardShortcuts } from "./three-d/useThreeDKeyboardShortcuts";
import { useAddRoomNavigation } from "./three-d/useAddRoomNavigation";
import { useFlatRooms } from "./three-d/useFlatRooms";
import { SUN_INTENSITY } from "./three-d/SceneEnvironment";
import { ToolsDrawerPanel } from "./three-d/ToolsDrawerPanel";
import { MoveModeBar } from "./three-d/MoveModeBar";
import { applyFloorPick, pickShopFloorTile } from "@/features/studio/applyFloorPick";
import { loadImageAspect, shopTextureUrl, shopWallTileCovering, wallpaperRepeatX } from "@/lib/shopSurfaceTexture";
import { getMaterials, type Material } from "@/lib/api";
import { floorMaterialParams } from "@/lib/floorMaterials";
import { applyWallpaperRapport } from "@/features/studio/wallpaperRapport";
import { keepFocusOnNextSwitch, useRoomFocus } from "./three-d/useRoomFocus";
import { DesignPanelDock } from "./three-d/DesignPanelDock";
import { ThreeDOverlaySheets } from "./three-d/ThreeDOverlaySheets";
import { useTranslation } from "react-i18next";
import { RenderSheet } from "@/components/studio/RenderSheet";
import { StageBanner } from "@/components/studio/StageBanner";
import { PhoneMenuRows } from "@/components/studio/PhoneMenuRows";
import { PipeCardSheet } from "./three-d/PipeCard";
import { TapDebugPanel } from "@/components/studio/TapDebugPanel";
import { ViewStillSheet, viewStillFilename, type ViewStill } from "@/components/studio/ViewStillSheet";
import { ThreeDCanvasScene } from "./three-d/ThreeDCanvasScene";
import { usePlaceFromLink } from "./three-d/usePlaceFromLink";

import { TapHint, shouldShowTapHint, useTapHintSeen } from "@/components/studio/TapHint";
import { isStudioTourDone, type StudioTourStepId } from "@/lib/studioTour";
import { emitTourEvent } from "@/lib/studioTourEvents";
import { tourScenePick } from "./three-d/tourScenePick";
import { studioTourReady, usePendingPracticeCleanup, useStudioTourWiring, useWaitOver } from "./three-d/useStudioTourWiring";
export { RoomScene, SceneLighting, BrandedSky, PlacedLights };

/**
 * The 3D studio page — one layout, the phone's, on every screen width
 * (2026-12-06: the owner uses the studio on a phone only): the toolbar drawer, the
 * live 3D viewport (R3F canvas + surface radial menu + contextual sheets),
 * and the design panel dock. Most of the page's actual R3F rendering code,
 * pure helpers, and self-contained interaction logic live in ./three-d/*,
 * split out for file-size and cohesion — every file there that says "Split
 * out of ThreeDPage.tsx" is referring to this comment. Notably:
 *   - constants.ts, helpers.ts        — shared types/constants, pure math
 *   - openingGeometry.ts, useOpeningCreation.ts — window/door placement math
 *   - useExclusiveSelection.ts        — mutually-exclusive object selection
 *   - useSurfaceRadialMenu.ts, radialMenuItems.ts — the "aylana" context menu
 *   - useCanvasFraming.ts             — camera framing / canvas aspect
 *   - useCanvasCapture.ts             — screenshot + thumbnail capture
 *   - useThreeDKeyboardShortcuts.ts   — keyboard shortcuts
 *   - useAddRoomNavigation.ts         — "+ add room" wizard hand-off
 *   - ToolsDrawerPanel.tsx,
 *     DesignPanelDock.tsx, ThreeDOverlaySheets.tsx — page chrome components
 *   - ThreeDCanvasScene.tsx (plus RoomShell.tsx, SceneEnvironment.tsx,
 *     CameraControls.tsx, LightingComponents.tsx, ElectricalComponents.tsx,
 *     SiblingRoomLayout.tsx, WallComponents.tsx, FloorCeiling.tsx,
 *     RoomScanOverlay.tsx) — the R3F scene tree itself
 * This file stays the single default-exported page component — plus the
 * legacy named re-exports below, which PlacementPage/SharedRoomPage
 * still import from this exact path — so it must keep
 * living at pages/studio/ThreeDPage.tsx.
 */

// Explicit (default-on since three r152, but pinned here so a future three
// upgrade can't silently regress the color pipeline)
THREE.ColorManagement.enabled = true;

export interface StudioContext {
  room: Room;
  onSave: () => Promise<void>;
  /** The middle of the header row, where the tab strip goes. Null until the
   *  header has mounted it — and absent entirely on a page that is not inside
   *  StudioPage's layout, which keeps the strip floating over its viewport. */
  cameraSlot?: HTMLDivElement | null;
  tabSlot?: HTMLDivElement | null;
  /** A node inside the header's ⋮ dropdown, for this page's own menu rows.
   *  Null while the dropdown is closed. */
  menuSlot?: HTMLDivElement | null;
  /** Closes the ⋮ dropdown — for a row that opens a sheet, which would
   *  otherwise sit under the still-open menu. */
  closeMenu?: () => void;
  /** Lets the header float over the viewport without a background (inside the
   *  native app only; StudioPage decides). On while the live 3D view shows. */
  setOverlayHeader?: (on: boolean) => void;
  /** The server's copy of this room is in the store (see StudioPage); edits
   *  made before then would be lost or would stop it loading. */
  roomReady?: boolean;
  /** The Studio tour is on screen (StudioPage owns it); rings and selections are put away. */
  studioTourActive?: boolean;
  /** The tour's current step, null while none is on screen. */
  studioTourStep?: StudioTourStepId | null;
  /** Tells StudioPage whether this is a live editing view the tour can run over. */
  setStudioTourReady?: (ready: boolean) => void;
  /** "?" was pressed away from the live 3D view: a camera or the 360 view goes back to 3D for it. */
  studioTourWanted?: boolean;
  /** Hands StudioPage the camera check the tour runs before each step (useTourCamera). */
  setStudioTourPrepare?: (prepare: ((id: StudioTourStepId, force: boolean) => number) | null) => void;
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export type { PhaseKey } from "@/lib/phases"

/** How long the tour waits for the furniture catalog (or the scene's first frame) before opening without it. */
const CATALOG_WAIT_MS = 8_000;

const exploreButton = "studio-surface-button min-h-11 min-w-11 rounded-full px-3 text-xs font-semibold";

export default function ThreeDPage() {
  const { t } = useTranslation()
  const { room, onSave, tabSlot, cameraSlot, menuSlot, closeMenu, setOverlayHeader, roomReady = false, studioTourActive = false, studioTourStep = null, setStudioTourReady, studioTourWanted = false, setStudioTourPrepare } = useOutletContext<StudioContext>();
  const geometry = useRoomStore((s) => s.geometry);
  const designState = useRoomStore((s) => s.designState);
  const highQuality3d = useRoomStore((s) => s.highQuality3d);
  const resetRoom = useRoomStore((s) => s.resetRoom);
  const addElement = useRoomStore((s) => s.addElement);
  const updateElement = useRoomStore((s) => s.updateElement);
  const removeElement = useRoomStore((s) => s.removeElement);
  const navigate = useNavigate();

  // Do'kon-managed 3D models (admin catalog) — fetched once per studio
  // session and mirrored into the room store so the "3D Modellar" panel and
  // every placement path can resolve/price them the same way as built-in and
  // user-uploaded models. EVERY page: the studio wants the full list — one
  // page of 100 left prod's 101st model, the toilet, off the floor ring's
  // «Santexnika» (QA #453), and on a phone the rings are the only way in.
  // Only pieces with a 3-D model: photo-only shop listings (the demo stores)
  // cannot be placed. The page reader is passed in so tests that mock
  // `listCatalogFurniture` still feed it.
  const setCatalogFurniture = useRoomStore((s) => s.setCatalogFurniture);
  const { data: catalogFurnitureAll, isSuccess: catalogLoaded, isError: catalogFailed, fetchStatus: catalogFetchStatus } = useQuery({
    queryKey: ['catalog-furniture', 'all'],
    queryFn: () => listAllCatalogFurniture({ has_model: true }, listCatalogFurniture),
    staleTime: 60_000,
  });
  useEffect(() => {
    if (catalogFurnitureAll) setCatalogFurniture(catalogFurnitureAll);
  }, [catalogFurnitureAll, setCatalogFurniture]);
  // The tour's furniture step is there only if the arc has furniture to show (read from the
  // store), and its step list is fixed as it opens: it waits while the catalog query is still
  // pending — loaded, failed or paused offline all count as settled.
  const catalogQuerySettled = catalogLoaded || catalogFailed || catalogFetchStatus === "paused";

  // Same orientation the scene uses: X is wall A, Z is wall B
  const { W, D } = roomExtents(geometry, { W: room.length, D: room.width });
  const H = room.ceiling_height > 0 ? room.ceiling_height : 2.7;

  const { addingRoom, handleAddRoom, createRoomThroughWall } =
    useAddRoomNavigation({ room, onSave, resetRoom, navigate, W, D });
  /** The wall the new-room sheet is open for, or null. Held as the whole
   *  anchor, not just its side: the new room is placed against THIS wall. */
  const [newRoomWall, setNewRoomWall] = useState<WallAnchor | null>(null);

  // The top-down "Yuqori" preset was removed from this page — the 3D framing
  // is the only view now, so `preset` never changes. Kept as ViewPreset state
  // (not a narrowed literal) so the topView plumbing below stays type-correct.
  const [preset] = useState<ViewPreset>('corner');
  // One-time cleanup of the legacy add-room entry-view stash so a stale 'top'
  // written by an older session can't linger in sessionStorage.
  useEffect(() => {
    sessionStorage.removeItem('uytamir-studio-entry-view');
  }, []);
  const [presetVersion, setPresetVersion] = useState(0);
  // Two consecutive PerformanceMonitor declines required before killing shadows / composer
  const [declineCount, setDeclineCount] = useState(0);
  const pieces = useRoomStore((s) => s.furniture.length);
  const [touch] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)")?.matches);
  const { dpr, contact: showContactShadows } = studioBudget(touch, pieces, declineCount);
  const useComposer = highQuality3d && declineCount < 2;
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [lightsOn, setLightsOn] = useState(true);
  const [sceneLightOn, setSceneLightOn] = useState(true);
  // Shared with the walkthrough — see the note on `sunHour` in the store.
  const sunHour = useRoomStore((st) => st.sunHour);
  const setSunHour = useRoomStore((st) => st.setSunHour);
  const today = useMemo(() => dayOfYear(new Date()), []);
  // Site and orientation are the room's own (Qibla section of the ⋮ menu):
  // Tashkent and wall A facing north until the user says otherwise.
  const roomLocation = useRoomStore((st) => st.designState.location);
  const facing = useRoomStore((st) => st.designState.facing);
  const sun = useMemo(() => sunPosition({
    hour: sunHour,
    dayOfYear: today,
    ...siteOf(roomLocation),
    facing,
    // The sun's own strength, as the user set it (2026-10-02). It is a PEAK:
    // the beam still thins through the day and goes out at night, so dusk
    // reads as dusk rather than as a dimmer switch.
    peakIntensity: SUN_INTENSITY,
  }), [sunHour, today, highQuality3d, roomLocation, facing]);
  // LiDAR scan reference layer (GLB overlay + object ghost boxes). ON by
  // default when the room actually has scan data, so a user who just
  // finished a LiDAR scan immediately sees their detected furniture instead
  // of landing on what looks like an empty room — previously this required
  // manually finding and toggling "Skan ko'rinishi" with no visible cue
  // anything had been detected.
  //
  // room.room_scan is folded in from an async fetch (StudioPage's apiRoom
  // query) and is still undefined on this component's first render, so a
  // useState lazy initializer here would freeze at false. Sync it in an
  // effect instead, once, the first time scan data actually arrives.
  const [showScan, setShowScan] = useState(false);
  // The room's own, saved with it (issue #183).
  const [showQibla, setShowQibla] = useQiblaVisible();
  const hasScan = !!room.room_scan;
  const scanAutoShownRef = useRef(false);
  useEffect(() => {
    if (hasScan && !scanAutoShownRef.current) {
      scanAutoShownRef.current = true;
      setShowScan(true);
    }
  }, [hasScan]);
  // Ghost indices already swapped for a real catalog model — hidden from then on.
  const [replacedGhosts, setReplacedGhosts] = useState<Set<number>>(() => new Set());
  // The scanned-object ghost currently being replaced from the catalog, if any.
  const [scanSwap, setScanSwap] = useState<ScanSwapRequest | null>(null);
  // 0 = full quality; 1 = safe-mode retry after a WebGL context failure
  const [glAttempt, setGlAttempt] = useState(0);

  // Project-card thumbnail: grabbed from the live canvas when the user
  // leaves this room's 3D view, so the pixels shown are what they last saw.
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  // The Studio tour's hand anchors, kept on the room as the camera sees it (TourHandAnchors).
  const tourWallAnchorRef = useRef<HTMLDivElement | null>(null);
  const tourFloorAnchorRef = useRef<HTMLDivElement | null>(null);
  const tourHandAnchors = useMemo(() => ({ wall: tourWallAnchorRef, floor: tourFloorAnchorRef }), []);
  useRoomThumbnailCapture(glCanvasRef, room.id);
  // Manual "Skrinshot" export — same glCanvasRef/preserveDrawingBuffer setup
  // as the thumbnail capture above, but PNG (lossless) and downloaded to the

  const {
    selectedFurId, setSelectedFurId, selectedFurIdRef,
    selectedPart, setSelectedPart, selectedPartRef,
    selectedDoorId, setSelectedDoorId,
    selectedLightId,
    selOpening, setSelOpening,
    selectFurniture, selectFurniturePart, selectDoor, selectLight, selectOpening, selectFixture, selectPipe,
    plumbingTarget, selectPlumbingTarget, clearAll: clearAllSelections,
  } = useExclusiveSelection();
  // The door/window editor panel (DoorLeaves.tsx) is a floating <Html> overlay
  // whose visibility is driven by selectedDoorId. onPointerMissed on the
  // <Canvas> below only clears it for clicks that land inside the canvas and
  // hit no mesh — a click anywhere else on the page (another tab, the
  // sidebar, the toolbar) never reaches it, leaving the panel stuck open. This
  // closes it on any genuine outside click while it's open, without
  // interfering with clicks inside the canvas (left to the existing
  // onPointerMissed/mesh-select handling) or inside the panel itself.
  useEffect(() => {
    if (selectedDoorId === null) return;
    const onPointerDownCapture = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      const canvas = glCanvasRef.current;
      if (canvas && (target === canvas || canvas.contains(target))) return;
      if (target instanceof Element && target.closest('[data-opening-editor-panel]')) return;
      setSelectedDoorId(null);
    };
    document.addEventListener('pointerdown', onPointerDownCapture, { capture: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDownCapture, { capture: true });
    };
  }, [selectedDoorId, setSelectedDoorId]);
  // Fixture armed in the palette; the next click in the 2D plan places it.
  const [armedLightType, setArmedLightType] = useState<LightTypeId | null>(null);
  const activeLayoutPos = useRoomStore((s) => s.layoutPos);
  // The Mebelirovka and Chiroqlar tabs open the same editor, pre-set to the
  // furnishing / lighting phase
  const location = useLocation();
  // «Рассчитать» opens the estimate over this page, which stays mounted under it (lib/smetaOverlay).
  const { open: smetaOpen, openSmeta } = useSmetaOverlay();
  const pathname = location.pathname;
  const isMebelTab = pathname.endsWith('/mebel');
  const isChiroqTab = pathname.endsWith('/chiroqlar');
  // Mebelirovka shows ONE viewport at a time: '3d' (default on entry) is the
  // live 3D scene, '2d' swaps it for the full-width top-view plan editor. The
  // 3D canvas stays mounted (just CSS-hidden) while in '2d', so toggling back
  // is instant and keeps the camera/scene state; the canvas-aspect
  // ResizeObserver in useCanvasFraming already ignores the zero-size updates
  // a hidden box produces. Other tabs are untouched by this flag.
  const [mebelView, setMebelView] = useState<'2d' | '3d'>('3d');
  // Chiroqlar gets the same one-viewport-at-a-time treatment: '3d' (default)
  // is the live scene, '2d' swaps it for the full-width reflected ceiling
  // plan. Same mount-and-hide trick as mebelView above.
  const [chiroqView, setChiroqView] = useState<'2d' | '3d'>('3d');
  // The header may float over the scene only while the scene fills the slot:
  // a 2D plan has its own content up there.
  const planShown = (isMebelTab && mebelView === '2d') || (isChiroqTab && chiroqView === '2d');
  useEffect(() => {
    setOverlayHeader?.(!planShown);
    return () => setOverlayHeader?.(false);
  }, [planShown, setOverlayHeader]);
  // Optional starting phase from the URL (?phase=…). The mobile wall-condition
  // step sets it so the studio opens on the first renovation stage that still
  // needs doing (an already-plastered wall skips Suvoq, a puttied wall skips
  // Suvoq + Shpaklovka). Earlier stages then render as done via the existing
  // positional check-mark logic. The wizard's post-creation hand-off passes
  // its first stage (lib/phases newRoomStudioPath: Quvurlar in a bathroom or kitchen, else Suvoq)
  // so a brand-new room opens at the START of the phase flow
  // (its walls are still bare plaster — nothing has been done to them yet).
  // With no link it opens at the last stage, Mebel, on the finished room (spec 2026-11-18; it was
  // Bo'yoq) — REOPENING a room (projects list, tab switches, direct links).
  const phaseParam = new URLSearchParams(location.search).get('phase')
  const openArgs = {
    phaseParam,
    roomKind: catalogRoomType(effectiveRoomType(room.room_type, room.name)),
    tab: isMebelTab ? 'mebel' as const : isChiroqTab ? 'chiroq' as const : undefined,
  }
  const initialPhase: PhaseKey = initialPhaseFor(openArgs)
  const [activePhase, setActivePhase] = useState<PhaseKey>(initialPhase)
  // Drop ?phase= once read, as ?ai_pin= below: it is a one-time hand-off, and a page back from the
  // smeta then reopens the finished room, not the wizard's first stage (phone QA 2026-12-06 b, #9b).
  // A reload keeps the stage through lib/studioResume, not the address.
  useEffect(() => {
    if (phaseParam === null) return;
    navigate({ search: studioHopSearch(location.search) }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  // Kept for such a reload (lib/studioResume writes it before one).
  useEffect(() => {
    rememberStudioPhase(room.id, activePhase)
  }, [room.id, activePhase])
  useEffect(() => () => forgetStudioPhase(room.id), [room.id])
  // The stage the 3D draws (lib/stageView, spec 2026-11-18) is separate from the panel's: only the
  // stage list changes it. The 3D always opens on the finished room (owner, 2026-12-17): a ?phase=
  // link or a kept stage opens the panel at that stage, never the 3D, which had shown a room
  // without its lights and furniture and the user had to find «Tayyor xona» to get them back. Every quick path — the radial ring, placing from it,
  // the render cameras — goes back to the finished room, so a user repainting the wall beside the
  // sofa never sees the sofa vanish. Set again whenever another room opens in this page.
  const setViewStage = useRoomStore((s) => s.setViewStage);
  const viewStage = useRoomStore((s) => s.viewStage);
  /** The corner menu's rings are open: the stage banner steps aside, as they rise over it. */
  useEffect(() => {
    setViewStage('full');
    return () => setViewStage('full');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id]);
  // Back from a reload of the app's own (a new version, lib/safeReload): the panel stage the user was
  // on (the 3D stays on the finished room), once the room has loaded (phone QA 2026-11-24 #12 and #393 #10) — unless this room was opened
  // with a ?phase= link: the address drops it at once (above), but it is the newer intent, so it
  // wins over the kept stage and is applied again once the room and its kind have loaded (mobile
  // measure 2026-12-10 #3, lib/studioResume).
  const [arrivalLink] = useState(() => ({ roomId: room.id, phase: phaseParam }));
  const linkPhase = arrivalLink.roomId === room.id && !isMebelTab && !isChiroqTab ? arrivalLink.phase : null;
  useResumedStage(room.id, roomReady, (kept) => {
    if (kept.phase) setActivePhase(initialPhaseFor({ ...openArgs, phaseParam: kept.phase }));
    setViewStage('full');
  }, linkPhase);
  /** A stage picked in the stage list: the panel and the 3D both go to it. */
  const pickStage = useCallback((phase: PhaseKey) => {
    setActivePhase(phase);
    setViewStage(phase);
  }, [setViewStage]);
  /** A quick path to a panel: the panel goes there, and the 3D stays at its stage, or goes forward to the
   *  panel's own when that does not show its things yet (mobile QA 2026-11-19, #350: opening the Montaj
   *  panel sent the view to the finished room). */
  const openPhasePanel = useCallback((phase: PhaseKey) => {
    setActivePhase(phase);
    const s = useRoomStore.getState();
    const kind = catalogRoomType(effectiveRoomType(s.roomType, s.name));
    setViewStage(stageAfterPlacing(phase, s.viewStage, visibleStages(kind).map((st) => st.key)));
  }, [setViewStage]);
  const [tapHintSeen, markTapHintSeen] = useTapHintSeen()
  // Mebelirovka: door/window editor sheet (reuses the room settings sheet)
  const [elementsSheetOpen, setElementsSheetOpen] = useState(false);
  const [showAddSheet, setShowAddSheet] = useState(false);
  /** The 360 camera: standing in the middle of the room at eye height. */
  const [panorama, setPanorama] = useState(false);
  /** Which fixed render camera the user is standing at, 1-based, or null. */
  const [cameraStation, setCameraStation] = useState<number | null>(null);
  const [cameraAspect, setCameraAspect] = useState<RenderAspect>(RENDER_ASPECTS[0]);
  /** Whether the camera button has its list open. */
  const [cameraListOpen, setCameraListOpen] = useState(false);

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
  const resetFitsHeader = useResetFitsHeader(tabSlot);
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
  // Wall tap → "Oyna" (radial menu) opens the same type/size/color chooser
  // RoomSettingsSheet's "+ Deraza" already uses, instead of dropping a
  // default-sized window immediately — holds where the wall was tapped so
  // the final window (whatever size gets picked) still centres on that spot.
  const [pendingWindowSpot, setPendingWindowSpot] = useState<{
    wallId: string; point: { x: number; y: number; z: number }; initialSillHeight: number;
  } | null>(null);
  // A pin shared to the mobile app arrives as ?ai_pin=…: open the AI sheet with it.
  const [aiPin] = useState(() => pinParam(location.search));
  const [showAiSheet, setShowAiSheet] = useState(aiPin !== null);
  // Drop the param once read: the tab strip carries location.search to the other
  // studio tabs, and the sheet must not reopen with the same pin there.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.has('ai_pin')) return;
    params.delete('ai_pin');
    const rest = params.toString();
    navigate({ search: rest ? `?${rest}` : '' }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  const [explore, setExplore] = useState<"top" | "walk" | null>(null);
  // Exploring is read-only. Never persist this temporary lock as a user preference.
  useEffect(() => {
    if (!explore || useViewLockStore.getState().locked) return;
    useViewLockStore.setState({ locked: true });
    return () => useViewLockStore.setState({ locked: false });
  }, [explore]);
  const [still, setStill] = useState<Blob | null>(null);
  const walk = (detail: number) => window.dispatchEvent(new CustomEvent("andoza:walk", { detail }));
  const [showRender, setShowRender] = useState(false);
  // "gallery" opens the saved pictures without rendering again; see RenderSheet.
  const [renderMode, setRenderMode] = useState<'render' | 'gallery'>('render');
  // The camera list's «✨ Render»: stand at the 360 camera (the only one a render is made from) and
  // open the render sheet. Nothing is sent here — the sheet's own button spends the credit (#365).
  const renderFromList = useCallback(() => {
    setPanorama(true);
    setCameraStation(null);
    setCameraListOpen(false);
    setRenderMode('render');
    setShowRender(true);
  }, []);
  const { data: savedRenders = [] } = useQuery({
    queryKey: ['renders', room.id],
    queryFn: () => listRenders(room.id),
    enabled: !!room.id,
    staleTime: 60_000,
  });
  const savedCount = useMemo(() => renderGroups(savedRenders).length, [savedRenders]);
  const [selectedWall, setSelectedWall] = useState<string | null>(null);
  const viewLocked = useViewLockStore((st) => st.locked);
  const [showPanel, setShowPanel] = useState(false);
  // A held door or window's own sheet (OpeningSheet, 2026-12-09). One sheet at a time at the bottom:
  // opening it puts the design panel away, and a design panel opening puts it away.
  const [openingSheet, setOpeningSheet] = useState<OpeningSel | null>(null);
  // «Skanerda topildi» (ScanReviewSheet, 2026-12-09): the same one-sheet-at-a-time rule.
  const [scanSheet, setScanSheet] = useState(false);
  const setScanSheetOpen = useCallback((open: boolean) => {
    if (open) { setShowPanel(false); setOpeningSheet(null); }
    setScanSheet(open);
  }, []);
  // The owned piece whose «Almashtiriladi» was tapped (scan sheet or its card): its catalog picker opens from this.
  const [ownedReplace, setOwnedReplace] = useState<string | null>(null);
  // The tour waits for the scan review sheet: shown first, and closed, before the tour opens.
  const scanHoldsTour = useScanHoldsTour(room.id, room.room_scan, scanSheet);
  // A selected owned piece that stops being drawn (a choice from the card, the scan sheet or a
  // replace) lets go of the selection: the Delete key must not reach a piece the user cannot see.
  useDropHiddenSelection(selectedFurId, setSelectedFurId);
  // A finish analysis the design has not taken yet: its confident items become «Hozirgi holat».
  useApplyFinishAnalysis(room.room_scan, roomReady);
  const openOpeningSheet = useCallback((sel: OpeningSel) => { setShowPanel(false); setScanSheet(false); setOpeningSheet(sel); }, []);
  const closeOpeningSheet = useCallback(() => setOpeningSheet(null), []);
  useEffect(() => { if (showPanel) { setOpeningSheet(null); setScanSheet(false); } }, [showPanel]);
  useEffect(() => {
    // Off at a camera station or the 360, which every render and saved frame is taken from (2026-11-18).
    const capturing = viewLocked || panorama || cameraStation != null;
    useRoomStore.getState().setPlumbingStage(plumbingStageOn(activePhase, showPanel, capturing));
    useRoomStore.getState().setPlumbingDrag(plumbingDragOn(activePhase, capturing));
  }, [viewLocked, activePhase, showPanel, panorama, cameraStation]);

  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  useOpeningFocus(controlsRef, viewLocked || studioTourActive ? null : openingSheet);

  // ── Surface radial menu (tap/press "aylana" on a wall/ceiling/floor) ──
  // Tapping a surface opens a ring of context icons at the press point for
  // quick edits without leaving the current phase.
  // A tap on a door or a window opens its sheet, selected (owner's call, 2026-12-09) — the leaf's own
  // handler does not select it the way the editing layer's hit plane does.
  const { radial, holdBind, closeRadial, dismissRadial: dismissRing, armedOpening, disarmOpening, armOpening, openRingFor } = useSurfaceRadialMenu(controlsRef, {
    onOpeningTap: (sel) => { selectOpening(sel); openOpeningSheet(sel); },
  });
  /** The sheet's «Turi»: the opening's ring of designs, centred in the 3D left above the sheet. */
  const pickOpeningStyle = useCallback((sel: OpeningSel) => {
    const el = useRoomStore.getState().geometry.walls.find((w) => w.id === sel.wallId)?.elements.find((e) => e.id === sel.elId);
    if (!el) return;
    const sheetTop = document.querySelector('[data-testid="opening-sheet"]')?.getBoundingClientRect().top ?? window.innerHeight;
    openRingFor(el.type === "eshik" ? "door" : "window", sel.wallId, sel.elId, { x: window.innerWidth / 2, y: Math.max(140, sheetTop / 2 + 20) });
  }, [openRingFor]);
  /** A tap away from an open ring. One tap selected the surface and opened
   *  its ring; one tap elsewhere takes both away — unless that tap was the
   *  second of a double tap arming a door, which keeps the door selected. */
  const dismissRadial = (at?: { x: number; y: number }) => {
    const armed = dismissRing(at);
    if (armed) return;
    clearAllSelections();
    setSelectedWall(null);
  };
  const moveRoomsOn = useRoomMoveStore((st) => st.active);
  const toggleMoveRooms = useRoomMoveStore((st) => st.toggle);
  // A tool, not a preference: put down when the studio is left.
  useEffect(() => () => useRoomMoveStore.getState().set(false), []);
  const toggleViewLock = useViewLockStore((st) => st.toggle);
  /** Locking also puts away whatever was already up — a ring, a selection's
   *  panel, an armed door — or the lock would leave it stranded on screen. */
  const onToggleViewLock = () => {
    if (!viewLocked) {
      closeRadial();
      clearAllSelections();
      disarmOpening();
      setSelectedWall(null);
      setArmedLightType(null);
      setScanSheet(false);
      setOpeningSheet(null);
      setShowPanel(false);
    }
    toggleViewLock();
  };
  // Tapping a wall, the ceiling or the floor drops whatever was selected.
  // onPointerMissed only fires on a tap that hits NOTHING, so a tap on the
  // room itself left a model selected behind the ring — its outline, its tool
  // column and its label all still up, over a menu about the wall.
  const clearOnSurfaceTap = useRef(clearAllSelections);
  clearOnSurfaceTap.current = clearAllSelections;
  useEffect(() => { if (radial || showAiSheet) clearOnSurfaceTap.current(); }, [radial, showAiSheet]);
  useEffect(() => { clearOnSurfaceTap.current(); }, [room.id]);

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

  /**
   * Select a wall (or the floor) and, from a decorating phase, open the paint
   * panel for it — that jump is the whole point of clicking a surface there.
   *
   * Phases that own the panel for a placement workflow keep it. Forcing
   * 'boyoq' unconditionally meant one stray click on a wall replaced the
   * lighting panel mid-task, and since nothing switched back, the fixtures the
   * user was placing became unreachable.
   */
  function focusSurface(id: string) {
    // A tap away from a selected rail or machine only lets it go (phone QA 2026-12-21): the ring's own click,
    // which runs after this one, drops it and opens nothing, so the surface is not lit here either.
    if (useFixtureSelection.getState().sel) return;
    // Highlight the surface + drop any selected window/door. The design
    // actions themselves now live in the radial menu (openSurfaceMenu), which
    // opens on the same click — so we no longer force the paint panel here.
    setSelOpening(null);
    setSelectedWall(id);
    // The tour's "tap a wall" step is done; its ring is closed by the effect beside the tour wiring.
    // The furniture step keeps it: its Mebel is that step.
    if (studioTourActive && studioTourStep !== "furniture") { emitTourEvent("surface-picked"); closeRadial(); }
  }

  /** A furniture pick. On the tour's "tap a wall" step it does the step too: the scene's
   *  middle is often a piece of furniture, and a tap there must not leave the step hanging. The
   *  pick is let go with the wall once the step moves on (the effect beside the tour wiring). */
  function pickFurniture(id: string | null) {
    selectFurniture(id);
    if (id) setShowPanel(false);
    if (id && studioTourActive && studioTourStep === "surface") emitTourEvent("surface-picked");
  }
  /** Every other pick in the scene, as the "tap a wall" step sees it (tourScenePick): a light,
   *  a rail, a pipe, a door or window does the step too, and opens nothing over the tour. */
  const onSurfaceStep = () => studioTourActive && studioTourStep === "surface";
  const scenePick = <T,>(select: (value: T) => void) => tourScenePick(select, onSurfaceStep);

  /**
   * Drop a socket/switch where the wall was tapped.
   *
   * The tap already carries both things the Elektr tab would otherwise make
   * the user supply: which wall, and where along it — `wallGeom.alongM` is the
   * same projection a new window or door uses, so a device lands under the
   * finger rather than at some default spot. The height is the catalogue's,
   * not the tap's: sockets belong at 300mm and switches at 900mm whatever
   * height the wall happened to be touched at.
   */
  function placeElectricalAt(
    wallId: string,
    point: { x: number; y: number; z: number } | undefined,
    type: string,
    heightMmIn: number,
  ) {
    const g = wallGeom(wallId);
    if (!g || !point) return;
    const dims = ELECTRICAL_DIMS[type];
    const widthMm = (dims?.w ?? 0.1) * 1000;
    const margin = widthMm / 2 + 50;
    const lengthMm = g.length * 1000;
    const alongMm = g.alongM(point) * 1000;
    // Tapping a wall through the door or window on it would otherwise mount
    // the device on the leaf; the same rule the drag follows moves it clear.
    const heightMm = fitDeviceHeightMm(heightMmIn, (dims?.h ?? 0.1) * 1000, H * 1000);
    const openings = geometry.walls.find((w) => w.id === wallId)?.elements ?? [];
    const positionMm = lengthMm <= margin * 2
      ? lengthMm / 2
      : clearOfOpenings(
          alongMm,
          { widthMm, bottomMm: heightMm, topMm: heightMm + (dims?.h ?? 0.1) * 1000 },
          openings,
          lengthMm,
          margin,
        );
    useRoomStore.getState().addElectrical({
      id: nanoid(),
      type: type as PlacedElectrical['type'],
      wallId,
      positionMm,
      // Brought down if the room's ceiling is too low for it to hang at its
      // catalogue height — an air conditioner at 2400mm just fits a 2700mm
      // ceiling and would push through anything lower.
      heightMm,
    });
    // The Montaj panel lists it; the 3D stays at the stage it was at, or goes forward to Montaj so the
    // socket shows (mobile QA 2026-11-19, #345: it went to the finished room).
    setActivePhase('montaj');
    setViewStage(stageAfterPlacing('montaj', useRoomStore.getState().viewStage, visibleStages(stageRoomKind).map((st) => st.key)));
  }

  /**
   * The wall ring's Santexnika (PR3, 2026-11-24): a rail, a machine or a point on the tapped wall at the
   * tapped spot, or the nearest free place on that wall; a wall with none says so. The 3D goes forward to
   * the stage that draws it, and a rail or machine is selected, with its card, as a tap on it would.
   */
  function placeFixtureAt(wallId: string, point: { x: number; y: number; z: number } | undefined, what: RingFixture) {
    const store = useRoomStore.getState();
    if (what === 'heater') { store.setDesignState({ waterHeater: true }); return; }
    const lengthMm = (wallWalk(store.geometry).find((w) => w.id === wallId)?.lengthM ?? 0) * 1000;
    const along = point ? dragToPositionMm(store.geometry, wallId, point.x, point.z) : null;
    const positionMm = Math.min(lengthMm, Math.max(0, along ?? lengthMm / 2));
    const stages = visibleStages(stageRoomKind).map((st) => st.key);
    if (what === 'cold' || what === 'hot' || what === 'drain') {
      store.addPlumbing({
        id: nanoid(), kind: what, wallId, positionMm: Math.round(positionMm),
        heightMm: Math.max(0, Math.round((point?.y ?? 0.5) * 1000)), diameterMm: what === 'drain' ? 50 : 20,
      });
      setViewStage(stageAfterPlacing('quvurlar', useRoomStore.getState().viewStage, stages));
      return;
    }
    const placed = what === 'rail' ? store.addTowelRailAt(wallId, positionMm)
      : store.addWasherAt(wallId, positionMm, what === 'dish' ? { kind: 'dishwasher', widthMm: 600 } : what === 'sink' ? { kind: 'kitchen_sink' } : {});
    const name = t(what === 'rail' ? 'studio.santexnika.rail' : what === 'dish' ? 'studio.santexnika.dish' : what === 'sink' ? 'studio.santexnika.sink' : 'studio.santexnika.washer');
    if (!placed) { toast({ variant: 'warning', title: t('studio.santexnika.wall_no_room', { name }) }); return; }
    setViewStage(stageAfterPlacing('jihozlar', useRoomStore.getState().viewStage, stages));
    const now = useRoomStore.getState();
    const added = what === 'rail' ? now.towelRails[now.towelRails.length - 1] : now.washers[now.washers.length - 1];
    if (added) selectFixture({ kind: what === 'rail' ? 'rail' : 'machine', id: added.id });
  }

  /**
   * «Mebel» on the floor and wall rings (spec 2026-12-02): a floor piece where the floor was tapped, a wall
   * piece hung where the wall was. The 3D goes forward to the stage that draws furniture, and the new piece
   * is selected, as a tap on it would.
   */
  function placedMebel(id: string | null, stage: 'mebel' | 'chiroq' = 'mebel') {
    if (!id) return;
    setViewStage(stageAfterPlacing(stage, useRoomStore.getState().viewStage, visibleStages(stageRoomKind).map((st) => st.key)));
    selectFurniture(id);
  }
  /** The rings' «Mebel» source and actions. A function, so it reads the store selectors declared below. */
  function ringMebel() {
    return {
      catalog: ringCatalogFurniture,
      uploads: ringUserFurniture,
      onFloor: (pick: MebelPick, point: { x: number; y: number; z: number }) => placedMebel(placeOnFloor(pick, point)),
      onWall: (pick: MebelPick, wallId: string, point: { x: number; y: number; z: number } | undefined) =>
        placedMebel(hangOnWall(pick, wallId, point ?? null)),
      // A ceiling lamp off the ceiling ring's «Chiroq»: hung over the tapped spot, seen from Chiroq on.
      onCeiling: (pick: MebelPick, point: { x: number; y: number; z: number } | undefined) =>
        placedMebel(hangFromCeiling(pick, point ?? null), 'chiroq'),
    };
  }

  /** The tour's furniture step keeps only the ring's «Mebel», without its panel: the step is about
   *  placing a piece, and a tile or a panel picked mid-tour would not be put back (the corner menu
   *  locked its other categories the same way). */
  function tourRingItems(items: RadialItem[]): RadialItem[] {
    if (!studioTourActive || studioTourStep !== "furniture") return items;
    return items
      .filter((i) => i.key === "mebel")
      .map((i) => ({ ...i, children: i.children?.filter((c) => c.key !== "mebel:panel" && c.key !== "sx:panel") }));
  }

  /** The window the ring last made, so picking another style changes that one
   *  instead of adding a second window on top of it. */
  const lastStyledWindow = useRef<StyledWindow | null>(null);
  /** The same, for doors. */
  const lastStyledDoor = useRef<StyledWindow | null>(null);

  /**
   * Hands the finished panorama to the user as a file.
   *
   * Equirectangular and 2:1, which is what a 360 viewer reads: give it to one
   * and it wraps the room back around the viewer it was taken from.
   */
  const savePanorama = useCallback((canvas: HTMLCanvasElement) => {
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${room.name || 'xona'}-360.png`;
      a.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  }, [room.name]);

  /** The still a fixed camera's Render just took, on screen until closed. */
  const [viewStill, setViewStill] = useState<ViewStill | null>(null);
  /** Puts a finished still on screen (ViewStillSheet), to be saved from there,
   *  named by the camera and the shape so a set of four does not overwrite
   *  itself in the downloads folder. It used to go straight to a download link,
   *  which the phone app's WebView ignores: "Render" did nothing (QA re-check R2). */
  const saveView = useCallback((canvas: HTMLCanvasElement, aspect: RenderAspect, free?: boolean) => {
    if (explore && free) {
      canvas.toBlob(blob => {
        if (!blob) return;
        setStill(blob);
        setRenderMode("render");
        setShowRender(true);
      }, "image/jpeg", .92);
      return;
    }
    // A still of the view on screen (6b) is from no numbered camera.
    const station = free ? null : cameraStation ?? 1;
    canvas.toBlob((blob) => {
      if (!blob) return;
      setViewStill({
        blob, url: URL.createObjectURL(blob), station,
        filename: viewStillFilename(room.name, station, aspect.label),
      });
    }, 'image/png');
  }, [room.name, cameraStation, explore]);
  const closeViewStill = useCallback(() => {
    setViewStill((still) => { if (still) URL.revokeObjectURL(still.url); return null; });
  }, []);

  /**
   * Papers the tapped wall — or every wall, when the tap carried none, or when
   * the user tapped the same swatch twice to say they meant the whole room.
   */
  function applyWallpaperTo(wallId: string | undefined, url: string, allWalls = false, widthCm?: number | null, rapportCm?: number | null) {
    useRoomStore.getState().setWallCovering(allWalls ? 'ALL' : resolveTargetWall(wallId ?? null), {
      // The design panel's own mapping: repeatX is tiles per metre — one image
      // per roll width when the paper's width is known, else a 100 x 100 cm
      // sheet — undistorted.
      kind: 'texture', url, color: '#ffffff',
      repeatX: wallpaperRepeatX(widthCm), repeatY: 1.0, offsetX: 0, offsetY: 0, rotation: 0,
    });
    // A rapport given: repeated down the wall at that height (features/studio/wallpaperRapport).
    void applyWallpaperRapport(url, widthCm, rapportCm);
  }

  /** Tiles it instead — the same tile the floor would be laid in. */
  function applyWallTileTo(
    wallId: string | undefined, size: TileSize, face: TileFace, allWalls = false,
  ) {
    const target = allWalls ? 'ALL' : resolveTargetWall(wallId ?? null);
    const coverings = useRoomStore.getState().designState.wallCoverings;
    // Tiled to a height already: the new tile keeps that height and the paint above it.
    useRoomStore.getState().setWallCovering(target, wallTileCovering(size, face, coverings[target] ?? coverings.ALL));
  }

  /** A shop wall tile off the ring: its photo at its own size, priced as that product (WallSection's own). */
  async function applyShopWallTileTo(wallId: string | undefined, m: Material, allWalls = false) {
    const target = allWalls ? 'ALL' : resolveTargetWall(wallId ?? null);
    const url = shopTextureUrl(m);
    const aspect = url ? await loadImageAspect(url) : null;
    const coverings = useRoomStore.getState().designState.wallCoverings;
    const covering = shopWallTileCovering(m, aspect, coverings[target] ?? coverings.ALL);
    if (covering) useRoomStore.getState().setWallCovering(target, covering);
  }

  /**
   * A window of a chosen style, at the tapped spot, in one go.
   *
   * `createOpening('deraza', ...)` opens NewWindowSheet to ask for width,
   * height, style and colour. Picking the style off the ring answers the
   * question the sheet exists for, so this takes the sheet's own default size
   * and places the window directly; the sheet is still one tap away under
   * "O'lchamli" for a window that has to be exact.
   */
  function createWindowStyled(
    wallId: string,
    point: { x: number; y: number; z: number } | undefined,
    styleId: string,
  ) {
    const g = wallGeom(wallId);
    if (!g || !point) return;

    // The ring stays open, so a second style is the user reconsidering the
    // window they just made, not asking for another one beside it. Same spot,
    // same window: restyle it. A new window means tapping a new spot.
    const spot = windowSpotKey(wallId, point);
    const last = lastStyledWindow.current;
    const wallNow = useRoomStore.getState().geometry.walls.find((w) => w.id === last?.wallId);
    // ...unless it has since been deleted, in which case make a new one.
    // A panorama brings its own size, floor to near the ceiling (phone QA 2026-12, K8); the rest 900 x 1200.
    const preset = windowStyleSize(styleId, H * 1000, g.length * 1000);
    const width = preset?.width ?? 900;
    const height = preset?.height ?? 1200;
    const { position, sill_height: tappedSill } = computeOpeningRect(g, point, width, height, false);
    const sill_height = preset?.sill_height ?? tappedSill;
    if (restylesExisting(last, spot, wallNow?.elements)) {
      updateElement(last.wallId, last.id, { styleId, width, height, sill_height, position });
      return;
    }

    addElement(wallId, { type: 'deraza', width, height, sill_height, position, styleId });
    // addElement mints the id itself, and appends, so the new opening is the
    // last one on that wall.
    const wall = useRoomStore.getState().geometry.walls.find((w) => w.id === wallId);
    const added = wall?.elements?.[wall.elements.length - 1];
    lastStyledWindow.current = added ? { spot, wallId, id: added.id } : null;
    setSelectedWall(wallId);
  }

  /**
   * A door of a chosen style, at the tapped spot, at the standard 900 x 2100.
   *
   * Same rule as the windows: the ring stays open, so a second style is the
   * user reconsidering the door in front of them rather than asking for
   * another one beside it.
   */
  function createDoorStyled(
    wallId: string,
    point: { x: number; y: number; z: number } | undefined,
    styleId: string,
  ) {
    const g = wallGeom(wallId);
    if (!g || !point) return;

    const spot = windowSpotKey(wallId, point);
    const last = lastStyledDoor.current;
    const wallNow = useRoomStore.getState().geometry.walls.find((w) => w.id === last?.wallId);
    if (restylesExisting(last, spot, wallNow?.elements)) {
      updateElement(last.wallId, last.id, { styleId });
      return;
    }

    const { position, sill_height } = computeOpeningRect(g, point, 900, 2100, true);
    addElement(wallId, { type: 'eshik', width: 900, height: 2100, sill_height, position, styleId });
    const wall = useRoomStore.getState().geometry.walls.find((w) => w.id === wallId);
    const added = wall?.elements?.[wall.elements.length - 1];
    lastStyledDoor.current = added ? { spot, wallId, id: added.id } : null;
    setSelectedWall(wallId);
  }

  /**
   * Hang a fixture where the ceiling was tapped.
   *
   * The tap already says where the light goes, which is the one thing the
   * panel would otherwise make the user supply twice — so the point is used
   * directly, clamped inside the room rather than trusted blindly, since a
   * tap near the edge would otherwise hang a chandelier in the wall.
   */
  function placeLightAt(point: { x: number; y: number; z: number } | undefined, type: string) {
    if (!point) return;
    const t = LIGHT_TYPES.find((l) => l.id === type);
    const halfW = (t?.sizeM.w ?? 0.3) / 2;
    const halfD = (t?.sizeM.d ?? 0.3) / 2;
    const clamp = (v: number, half: number, span: number) =>
      Math.min(Math.max(v, -span / 2 + half), span / 2 - half);
    const light = {
      id: nanoid(),
      type: type as LightTypeId,
      xMm: Math.round((clamp(point.x, halfW, W) + W / 2) * 1000),
      zMm: Math.round((clamp(point.z, halfD, D) + D / 2) * 1000),
      ...(t?.mount === 'wall' ? { wallId: 'A' as const } : {}),
    };
    const state = useRoomStore.getState();
    const existing = state.lights.find(l => l.type === light.type && l.xMm === light.xMm &&
      l.zMm === light.zMm && l.wallId === light.wallId);
    if (existing) selectLight(existing.id);
    else state.addLight(light);
    openPhasePanel('chiroq');
  }

  const addSheetSection: 'wallpaper' | 'lyustra' | 'furniture' =
    activePhase === 'boyoq' ? 'wallpaper' : activePhase === 'montaj' ? 'lyustra' : 'furniture';

  /** Opens the design panel at a stage. */
  const openPanelAt = useCallback((phase: 'boyoq' | 'chiroq' | 'mebel' | 'quvurlar' | 'jihozlar' | 'pol' | 'montaj') => {
    openPhasePanel(phase);
    setShowPanel(true);
  }, [openPhasePanel]);
  // A tap on the boxed-in riser opens Quvurlar, where the bare riser drags (#365).
  const openPipes = useCallback(() => openPanelAt('quvurlar'), [openPanelAt]);
  const { toast } = useToast();

  // The same query key and scope the design panel's Oboy tab uses, so the ring
  // and the panel share one cache entry and an upload in either shows in both.
  const { data: wallpapers = [] } = useQuery<WallpaperEntry[]>({
    queryKey: ['wallpapers', 'oboy'],
    queryFn: () => listStudioWallpapers('oboy'),
    staleTime: 60_000,
  });
  // The shops' tiles for the floor's and the wall's «Kafel» rings (2026-12-17): the same queries the Pol
  // panel (ShopFloorPicker) and the wall panel's Kafel tab make, so one fetch serves both.
  const { data: shopFloorTiles } = useQuery({
    queryKey: ['materials', 'plitka', ''],
    queryFn: () => getMaterials(floorMaterialParams('plitka', '')),
    staleTime: 10 * 60 * 1000,
  });
  const { data: shopWallTiles } = useQuery({
    queryKey: ['materials', 'plitka', 'devor'],
    queryFn: () => getMaterials({ category: 'plitka', surface: 'devor', per_page: 20 }),
    staleTime: 10 * 60 * 1000,
  });

  const { wallGeom, computeOpeningRect, createOpening } = useOpeningCreation({
    W, D, H, geometry, addElement, setPendingWindowSpot, setSelectedWall,
  });

  // Live aspect ratio of the 3D canvas, the camera framing it drives, and the
  // resulting orbit-distance limits — see useCanvasFraming for the full story.
  const { canvasBoxRef, cam, initCam, topMinDist, maxPolarAngle } = useCanvasFraming({
    preset, W, D, H, roomId: room.id, setPresetVersion, presetVersion,
  });

  const topView = preset === "top";

  // The rest of the flat (fetched outside the Canvas — contexts don't bridge
  // into the R3F tree).
  //
  // NOT gated on `topView` any more, and that gate is why the neighbouring
  // rooms had stopped appearing at all: `preset` has been pinned to 'corner'
  // since the top-down view was removed from this page, so `topView` is a
  // constant false, so this query never ran and `aptRooms` was permanently
  // undefined. Every consumer of it — the sibling rooms, the "+ add room"
  // occupancy check, and the layout backfill below — was dead code. Creating a
  // second room then looked exactly like the first one being deleted: it was
  // simply never drawn.
  const aptId = room.apartment_id && room.apartment_id !== 'local' ? room.apartment_id : null;
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  // The flat's rooms, refreshed on every room switch — see useFlatRooms for
  // why the plain query left a neighbour drawn from a stale list.
  const aptRooms = useFlatRooms(aptId, room.id);
  // A shop model the room was opened to place (?place=, from the mobile app).
  usePlaceFromLink({
    // Wait for the openings shared by the surrounding rooms before finding a free spot.
    roomReady: roomReady && !viewLocked && (!aptId || !!aptRooms || queryClient.getQueryState(['apt-rooms', aptId])?.status === 'error'),
    onPlaced: useCallback((item) => {
      toast({ variant: 'success', title: t('studio.mebel.placed_from_link', { name: item.name_uz }) });
    }, [toast, t]),
    onFailed: useCallback(() => {
      toast({ variant: 'error', title: t('studio.mebel.place_link_failed') });
    }, [toast, t]),
  });
  /** Which room the canvas shows alone, or null for the whole flat. Up here, not in the canvas,
   *  since the phone's room chip switches it too (owner's brief 2026-12-02, «B2»). */
  const [focusedRoomId, setFocusedRoomId] = useRoomFocus(room.id, location.search);
  const flatShown = (aptRooms?.length ?? 0) > 1;
  // «Yangi xona N»: the next number the flat has not used. Unknown until its rooms load —
  // then the name is worked out from them when the room is made.
  const newRoomName = aptRooms ? nextNewRoomName(aptRooms.map((r) => r.name)) : undefined;
  // The camera around the tour: the normal view before each step, back where it was after (K1–K4).
  const { cleanRef: tourCleanRef, override: tourPoseOverride, snapVersion: tourSnapVersion, prepare: prepareTourStep, end: endTourCamera } = useTourCamera({
    controlsRef, presetVersion, setPresetVersion, focusedRoomId, setFocusedRoomId, roomId: room.id,
    panorama, cameraStation, setPanorama, setCameraStation, wanted: studioTourWanted,
  });
  useEffect(() => {
    setStudioTourPrepare?.(prepareTourStep);
    return () => setStudioTourPrepare?.(null);
  }, [prepareTourStep, setStudioTourPrepare]);
  /** Another room of the flat, saved first so what was done here is there on coming back. */
  const openRoom = async (id: string) => {
    closeMenu?.();
    try { await onSave(); } catch { /* offline — switch anyway */ }
    navigate(`/studio/${id}/ichkarida`);
  };

  async function handleDeleteSibling(id: string, name: string) {
    if (!(await confirm({ title: t('studio.three_d.xonani_ochirish_tasdiq', { name }), description: t('studio.page.qaytarib_bolmaydi'), destructive: true }))) return;
    try {
      await deleteRoom(id);
      queryClient.invalidateQueries({ queryKey: ['apt-rooms', aptId] });
    } catch (err) {
      toast({ variant: 'error', title: t('studio.page.xona_ochirilmadi'), description: err instanceof Error ? err.message : undefined });
    }
  }

  /** Deletes the open room only — never the project. Shown only while the
   *  flat has another room, so it opens that one afterwards. */
  async function handleDeleteActiveRoom() {
    const next = aptRooms?.find((r) => r.id !== room.id);
    if (!next) return;
    if (!(await confirm({ title: t('studio.three_d.xonani_ochirish_tasdiq', { name: room.name }), description: t('studio.page.qaytarib_bolmaydi'), destructive: true }))) return;
    try {
      await deleteRoom(room.id);
      // The room is gone, so its unsaved edits are too: no save, no leave-guard.
      useRoomStore.getState().markSaved();
      queryClient.invalidateQueries({ queryKey: ['apt-rooms', aptId] });
      navigate(`/studio/${next.id}/ichkarida`);
    } catch (err) {
      toast({ variant: 'error', title: t('studio.page.xona_ochirilmadi'), description: err instanceof Error ? err.message : undefined });
    }
  }

  // Backfill: an unpositioned room is given its slot and saved — through
  // onSave, never a state write of its own (see useLayoutPosBackfill).
  useLayoutPosBackfill({ aptRooms, roomId: room.id, roomReady, W, D, onSave });

  // Keyboard shortcuts — desktop power-user navigation
  useThreeDKeyboardShortcuts({
    setToolMode, setSceneLightOn, setLightsOn, setPresetVersion,
    selectedFurIdRef, selectedPartRef, setSelectedPart, setSelectedFurId, setSelectedWall,
  });

  // Leaving part mode (or switching rooms) drops any live part selection
  useEffect(() => {
    if (toolMode !== 'part') setSelectedPart(null);
  }, [toolMode, setSelectedPart]);
  useEffect(() => { setSelectedPart(null); }, [room.id, setSelectedPart]);

  // The room's stages: Quvurlar and Jihozlar only in a bathroom or kitchen (spec 2026-11-08, 2026-11-18).
  // The ring's Santexnika offers the boiler until the room has one (PR3).
  const ringWaterHeater = useRoomStore((s) => s.designState.waterHeater === true);
  // The models the floor and wall rings' «Mebel» offer: the corner menu's own source (spec 2026-12-02).
  const ringCatalogFurniture = useRoomStore((s) => s.catalogFurniture);
  const ringUserFurniture = useRoomStore((s) => s.userFurniture);
  // The ring and the AI designer go by the kind just picked, not the fetched copy (lib/roomType menuRoomType).
  const storeRoomId = useRoomStore((s) => s.roomId);
  const menuRoomTypeNow = menuRoomType({ roomId: storeRoomId, roomType: useRoomStore((s) => s.roomType) }, room);
  // The tour's furniture step is on the floor's Mebel: only when that has a piece to place.
  const floorMebelHasPieces = useMemo(
    () => mebelRingHasPieces('pol', { catalog: ringCatalogFurniture, uploads: ringUserFurniture, roomType: menuRoomTypeNow }),
    [ringCatalogFurniture, ringUserFurniture, menuRoomTypeNow],
  );
  const stageRoomKind = catalogRoomType(effectiveRoomType(useRoomStore((s) => s.roomType), useRoomStore((s) => s.name)));
  const stages = visibleStages(stageRoomKind);

  // One layout on every width, the phone's (2026-12-06): no stage list down the left and no docked
  // design panel on the right — the stages are ⋮ rows (PhoneMenuRows), and the panel is the sheet the
  // floor, wall and ceiling rings open.
  return (
    <div className="studio-no-select flex flex-col h-full">

      {/* ── Center: toolbar + canvas ─────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0">

        {/* Toolbar — current phase, then view preset, transform tools, view
            controls, lighting, AI, each cluster separated by a divider. This
            is the studio's only toolbar row now that the header absorbed the
            old separate tab-nav row (see StudioPage.tsx). */}
        <ToolsDrawerPanel
          menuSlot={menuSlot}
          closeMenu={closeMenu}
          showQibla={showQibla}
          setShowQibla={setShowQibla}
          sceneLightOn={sceneLightOn}
          sunHour={sunHour}
          setSunHour={setSunHour}
          setShowPanel={setShowPanel}
          rooms={aptRooms}
          activeRoomId={room.id}
          onOpenRoom={openRoom}
          onOpenSmeta={openSmeta}
          // Move-rooms and "My renders" are rows here rather than a second row of
          // buttons over the 3D (owner's brief 2026-12-02, «B1»).
          moveRooms={flatShown && !viewLocked && showsEditingCorners({ panorama, cameraStation })
            ? { on: moveRoomsOn, toggle: toggleMoveRooms } : undefined}
          gallery={savedCount > 0 && showsEditingCorners({ panorama, cameraStation })
            ? { count: savedCount, open: () => { setRenderMode('gallery'); setShowRender(true); } } : undefined}
          // The sheet (furniture and «Devor va pol» with its photo step) is there for any scanned room.
          scanItems={!viewLocked && hasScan ? () => setScanSheetOpen(true) : undefined}
          // ⟲ where the header slot is too narrow for it beside the camera, AI and lock (a phone browser).
          resetView={!resetFitsHeader && showsResetView({ panorama, cameraStation, view: pickedView }) ? resetView : undefined}
          // The stage and the room's kind lead the menu (owner's brief 2026-12-02, «ha, topshir»).
          top={!viewLocked && !planShown ? (
            <PhoneMenuRows
              roomId={storeRoomId === room.id ? room.id : undefined}
              stages={stages}
              view={viewStage}
              // A stage picked here opens its panel too (owner 2026-12-07, «Ha, tuzat»): before, only Demontaj did
              // (phone QA 2026-12-06 #1) and the rest only turned the 3D. «Tayyor xona» (onFull) has no panel.
              onPick={pickStage}
              onOpenPanel={() => setShowPanel(true)}
              onFull={() => setViewStage('full')}
              flat={flatShown && showsEditingCorners({ panorama, cameraStation })
                ? { on: focusedRoomId === null, toggle: () => setFocusedRoomId(focusedRoomId === null ? room.id : null) } : undefined}
              onDone={closeMenu}
            />
          ) : undefined}
        />

        {/* Canvas area. relative: anchors the Mebelirovka top-right control
            row below, which must survive the 2D/3D viewport swap (the 3D box
            is display:none in 2D mode, so anything pinned inside it would
            vanish — and the switch itself has to stay put so its knob can
            animate across the swap). */}
        <div className="flex-1 min-h-0 flex flex-col relative">
        {/* Stories-style tab navigation — owns this viewport's top row
            (arrows at the corners, current tab name centered), which is why
            the corner control clusters below all start at top-16 instead of
            top-3: the strip keeps one consistent click spot on every tab. */}
        {/* Left out while there is a header row: the smeta is a ⋮ menu row instead, so the
            floating header is just its buttons and the 3D view gets the screen. */}
        {!tabSlot && <StudioTabStrip roomId={room.id} />}
        {/* Mebelirovka: one viewport at a time. The 2D/3D pill switch swaps
            the full-width top-view plan editor ('2d') for the live 3D
            viewport ('3d', the default). z-20 matches the other corner
            controls: above the canvas and z-10 clusters, below the drop
            overlay (z-40). */}
        {!viewLocked && (isMebelTab || isChiroqTab) && !tourHidesFloating && (
          <div className="absolute top-16 right-3 z-20 flex items-center gap-2">
            <PlanViewToggle
              glass
              view={isMebelTab ? mebelView : chiroqView}
              onToggle={() =>
                isMebelTab
                  ? setMebelView((v) => (v === '3d' ? '2d' : '3d'))
                  : setChiroqView((v) => (v === '3d' ? '2d' : '3d'))
              }
            />
          </div>
        )}
        {/* Mebelirovka 2D mode: the top-view plan editor takes the whole slot */}
        {isMebelTab && mebelView === '2d' && (
          <div className="flex-1 min-w-0 min-h-0 bg-[#F6F4EF]">
            <MebelPlanView />
          </div>
        )}
        {/* Chiroqlar 2D mode: the reflected ceiling plan takes the whole slot
            (was a permanent side-by-side split; now toggled like Mebelirovka) */}
        {isChiroqTab && chiroqView === '2d' && (
          <div className="flex-1 min-w-0 min-h-0 bg-[#F6F4EF]">
            <ChiroqPlanView
              armedType={armedLightType}
              onPlaced={() => setArmedLightType(null)}
              selectedId={selectedLightId}
              onSelect={selectLight}
            />
          </div>
        )}
        {/* min-w-0 is load-bearing: R3F sets a pixel width/height ON the canvas
            element, which becomes its intrinsic size. A flex item defaults to
            min-width:auto, so once the canvas had been sized for the full-width
            3D tab, this column refused to shrink below that width when the plan
            editor claimed half the row — the canvas kept its old width, spilled
            under the design panel, and the centred render ended up off to the
            right. overflow-hidden keeps any future spill inside the slot. */}
        <div
          ref={canvasBoxRef}
          data-light-preview={showPanel && !viewLocked && activePhase === 'chiroq' || undefined}
          // Mebelirovka 2D mode hides (but keeps mounted) the whole 3D box so
          // toggling back to 3D is instant and loses no scene state.
          // isolate: the scene's labels (drei <Html>, z-index up to 210) stack
          // inside this box, so they stay under the header and its ⋮ menu,
          // which float over the scene inside the app.
          className={`flex-1 min-w-0 min-h-0 relative isolate overflow-hidden ${(isMebelTab && mebelView === '2d') || (isChiroqTab && chiroqView === '2d') ? 'hidden' : ''}`}
          // The first tap on the view also closes the phone hint; it does not stop
          // the tap, so the surface's menu still opens.
          data-tour="scene"
          // The tour's hand points at the upper part of the view, where the walls are (its
          // middle is often furniture).
          data-tour-hand-y="0.3"
          onPointerDownCapture={() => { if (tapHintShown) markTapHintSeen(); }}
        >
          {/* The tour's hand points here while it runs: on a wall the camera faces (TourHandAnchors,
              lib/tourHandSpots). A fixed height of the view missed the room when it does not fill the
              view (a turned scan, owner's phone 2026-12-15); data-tour-hand-y stays the fallback. */}
          <div ref={tourWallAnchorRef} data-tour-hand-for="scene" aria-hidden="true"
            className="pointer-events-none absolute h-0.5 w-0.5" style={{ display: 'none' }} />

          {/* The 3D at a stage (spec 2026-11-18): what is not in yet and the way back to the finished room. */}
          {/* Spec 2026-12-01 (laid out again 2026-12-02, «ha, topshir»): the bottom row is
              undo/redo alone, in the middle, 44 pt: the stage pill and the room-type chip that stood
              there are rows of the ⋮ menu now (PhoneMenuRows, passed to ToolsDrawerPanel above). The
              stage banner stays over it. No corner menu: the owner had it taken off the phone
              (2026-12-02, «Butunlay olib tashla»); what it held is on the floor, wall and ceiling rings. */}
          {!tourHidesFloating && !planShown && (
            <div
              data-testid="phone-bottom-bar"
              className="pointer-events-none absolute bottom-3 left-3 right-3 z-30 flex flex-col items-start gap-2"
            >
              {selectedFurId && !showPanel && !viewLocked && !showAiSheet && !panorama && cameraStation == null
                ? <FurnitureActions key={selectedFurId} id={selectedFurId} close={clearAllSelections} />
                : <StageBanner compact />}
              {!selectedFurId && !showPanel && !viewLocked && !showAiSheet && !panorama && cameraStation == null && !studioTourActive && !moveRoomsOn &&
                <RoomItemPicker pick={pickFurniture} />}
              <div data-testid="phone-bottom-row" className="flex w-full items-center justify-center">
                <div data-tour="undo" className="pointer-events-auto flex-shrink-0">
                  <UndoRedoButtons floating disabled={viewLocked} />
                </div>
              </div>
            </div>
          )}

          {/* Moving rooms: its button is a ⋮ row now (owner's brief 2026-12-02, «B1»),
              so the mode says it is on, at the top, with the way out. */}
          {moveRoomsOn && !viewLocked && showsEditingCorners({ panorama, cameraStation }) && (
            <MoveModeBar onDone={toggleMoveRooms} />
          )}

          {/* The selected pipe's card, docked at the bottom (phone QA 2026-11-29); not under a camera station or the 360. */}
          {!panorama && cameraStation == null && <PipeCardSheet />}
          {/* Phone QA only: `?tapdebug=1` shows a tap log; nothing at all without it (lib/tapDebug). */}
          <TapDebugPanel />

          {tapHintShown && (
            <div className="pointer-events-none absolute inset-x-3 bottom-24 z-30">
              <TapHint onDismiss={markTapHintSeen} />
            </div>
          )}

          {/* View mode — relocated here from the tools drawer's old
              "Ko'rinish" chips + cutaway button. One segmented control pinned
              to the viewport's top-right corner, exposing the same three-state
              CutawayMode machine the old cycling button did: 3D = normal
              interior view ('off'), Tashqi = auto cutaway ('auto' — walls
              facing the camera hide). The K key still toggles the two
              states. z-20: above
              the canvas and the z-10 button clusters, below the drop overlay
              (z-40) and the mobile panel/backdrop tier (z-40/50).
              On the Mebelirovka tab the segment instead renders in the
              slot-level top-right control row (next to the 2D/3D switch), so
              it is skipped here. */}

          {/* Mebelirovka quick actions — doors/windows editor + 3D model import */}
          {!viewLocked && isMebelTab && !tourHidesFloating && (
            // top-28: the 2D/3D + view-mode row (at top-16, right-anchored)
            // spans nearly the whole width of a phone and would run over these pills.
            <div className="absolute top-28 left-3 z-10 flex flex-col gap-2">
              <button
                onClick={() => setElementsSheetOpen(true)}
                title={t("studio.eshik_deraza_tahrirlash")}
                className="studio-surface-button studio-surface-icon flex items-center gap-2 px-3 py-2 rounded-xl text-[12px] font-semibold"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="4" y="3" width="9" height="18" rx="1" />
                  <circle cx="10.5" cy="12" r="0.8" fill="currentColor" />
                  <rect x="16" y="6" width="5" height="7" rx="0.5" />
                  <path d="M18.5 6v7M16 9.5h5" />
                </svg>
                {t('studio.three_d.eshik_deraza')}
              </button>
            </div>
          )}

          {/* The orange "Buyum qo'shish" CTA stood here until the user asked
              for it to go (2026-09-28). The corner arc offers the same things
              and the sheet is still reachable from the design panel. */}

          {/* Bottom-left: the cameras, the lock, "My renders" and the chosen
              camera's Render — see CameraBar. */}
          {/* The camera, AI designer and lock stand in the header row (spec 2026-12-01),
              beside ? and ⋮; without a header slot to go into, at the top right of the view. */}
          {!explore && !tourHidesFloating && (() => {
            const tools = (
              <PhoneTopTools
                listOpen={cameraListOpen}
                onToggleList={() => setCameraListOpen((open) => !open)}
                onPick={enterCamera}
                panorama={panorama}
                cameraStation={cameraStation}
                view={pickedView}
                onView={pickView}
                showViews={!moveRoomsOn}
                onSnapshot={snapshotView}
                onRender={renderFromList}
                viewLocked={viewLocked}
                onToggleLock={onToggleViewLock}
                onOpenAi={() => setShowAiSheet(true)}
                lockTourVariant={lockTourVariant}
                onResetView={resetView}
                resetInMenu={!resetFitsHeader}
              />
            );
            return tabSlot ? createPortal(tools, tabSlot) : <div className="absolute right-3 top-3 z-30">{tools}</div>;
          })()}
          {!explore && !tourHidesFloating && <CameraBar
            cameraSlot={cameraSlot}
            listOpen={cameraListOpen}
            onToggleList={() => setCameraListOpen((open) => !open)}
            onPick={enterCamera}
            panorama={panorama}
            cameraStation={cameraStation}
            view={pickedView}
            onView={pickView}
            showViews={!moveRoomsOn}
            onSnapshot={snapshotView}
            onRender={renderFromList}
            aspect={cameraAspect}
            onAspect={setCameraAspect}
            onRender360={() => { setRenderMode('render'); setShowRender(true); }}
            onRenderStill={requestViewCapture}
            savedCount={savedCount}
            onOpenGallery={() => { setRenderMode('gallery'); setShowRender(true); }}
            flatShown={flatShown}
          />}

          {/* The tour's furniture step: «Polni bosing → Mebel → buyum». Its hole is the 3D, its hand
              points at the floor; there only while the floor's Mebel has a piece to place (the step is
              dropped otherwise, as it was with an empty corner menu). Taps go through. */}
          {showsEditingCorners({ panorama, cameraStation }) && floorMebelHasPieces && (
            <div data-tour="floor-mebel" data-tour-hand-y="0.78" aria-hidden="true" className="pointer-events-none absolute inset-0">
              <div ref={tourFloorAnchorRef} data-tour-hand-for="floor-mebel"
                className="pointer-events-none absolute h-0.5 w-0.5" style={{ display: 'none' }} />
            </div>
          )}

          <ThreeDCanvasScene
          paused={smetaOpen}
          armedOpeningId={armedOpening?.elId ?? null}
          onArmOpening={armOpening}
          onOpenOpeningSheet={openOpeningSheet}
            panorama={panorama}
            onPanoramaCaptured={savePanorama}
            cameraStation={cameraStation}
            cameraAspect={cameraAspect}
            onViewCaptured={saveView}
            glAttempt={glAttempt}
            setGlAttempt={setGlAttempt}
            initCam={initCam}
            dpr={dpr}
            glCanvasRef={glCanvasRef}
            onPointerMissed={() => { clearAllSelections(); disarmOpening(); setOpeningSheet(null); }}
            topView={topView}
            sceneLightOn={sceneLightOn}
            sun={sun}
            W={W}
            D={D}
            H={H}
            highQuality3d={highQuality3d}
            room={room}
            geometry={geometry}
            designState={designState}
            showContactShadows={showContactShadows}
            useComposer={useComposer}
            lightsOn={lightsOn}
            cutaway="off"
            selectedWall={selectedWall}
            focusSurface={focusSurface}
            holdBind={holdBind}
            selOpening={selOpening}
            selectOpening={scenePick(selectOpening)}
            updateElement={updateElement}
            removeElement={removeElement}
            controlsRef={controlsRef}
            tourCleanRef={tourCleanRef}
            poseOverride={tourPoseOverride}
            tourSnapVersion={tourSnapVersion}
            tourActive={studioTourActive}
            tourHandAnchors={tourHandAnchors}
            addingRoom={addingRoom}
            handleAddRoom={handleAddRoom}
            aptRooms={aptRooms}
            activeLayoutPos={activeLayoutPos}
            handleDeleteSibling={handleDeleteSibling}
            handleDeleteActiveRoom={handleDeleteActiveRoom}
            onSaveRoom={onSave}
            focusedRoomId={focusedRoomId}
            setFocusedRoomId={setFocusedRoomId}
            onSwitchRoom={async (id, offset, tap, keepFlat) => {
              // "Seamless switch": open the tapped room without the view
              // moving, and replay the tap on it (lib/roomSwitch). Its data
              // is already here from the flat's room list, so it opens at
              // once instead of waiting on a fetch.
              const target = aptRooms?.find((r) => r.id === id);
              if (target) queryClient.setQueryData(["room", id], target);
              beginRoomSwitch({ toId: id, ...offset, tap });
              try { await onSave(); } catch { /* offline — switch anyway */ }
              if (keepFlat) keepFocusOnNextSwitch();
              navigate(`/studio/${id}/ichkarida`);
            }}
            toolMode={toolMode}
            selectedFurId={selectedFurId}
            selectFurniture={pickFurniture}
            onReplaceOwned={setOwnedReplace}
            // Not while a camera station or the 360 is on: every render and saved frame is taken from one.
            onSelectFixture={panorama || cameraStation != null ? undefined : scenePick(selectFixture)}
            onSelectPipe={panorama || cameraStation != null ? undefined : scenePick(selectPipe)}
            onOpenPipes={panorama || cameraStation != null ? undefined : openPipes}
            selectedPart={selectedPart}
            selectFurniturePart={scenePick(selectFurniturePart)}
            showScan={showScan}
            showQibla={showQibla}
            replacedGhosts={replacedGhosts}
            setScanSwap={setScanSwap}
            plumbingTarget={plumbingTarget}
            selectPlumbingTarget={selectPlumbingTarget}
            selectedDoorId={selectedDoorId}
            selectDoor={scenePick(selectDoor)}
            selectedLightId={selectedLightId}
            selectLight={scenePick(selectLight)}
            cam={cam}
            presetVersion={presetVersion}
            setPresetVersion={setPresetVersion}
            topMinDist={topMinDist}
            maxPolarAngle={maxPolarAngle}
            setDeclineCount={setDeclineCount}
            onSceneDrawn={onSceneDrawn}
            sceneDrawn={sceneDrawn}
          />
        </div>
        </div>
      </div>

      {/* ── The design panel: a sheet the rings open ─────────────── */}
      {!viewLocked && <DesignPanelDock
        showPanel={showPanel}
        menuOpen={!!menuSlot || cameraListOpen}
        setShowPanel={setShowPanel}
        room={room}
        activePhase={activePhase}
        selectedWall={selectedWall}
        setSelectedWall={setSelectedWall}
        selectedLightId={selectedLightId}
        selectLight={selectLight}
        armedLightType={armedLightType}
        setArmedLightType={setArmedLightType}
        planMode={isChiroqTab && chiroqView === '2d'}
      />}

      {/* Press-and-hold delete, mounted once outside the canvas: it is ordinary
          DOM, and whichever item was held supplies its own label and action. */}
      {!viewLocked && <HoldDeleteButton />}
      <OpeningSheet
        sel={viewLocked ? null : openingSheet}
        onClose={closeOpeningSheet}
        onMove={(sel) => { selectOpening(sel); armOpening(sel.wallId, sel.elId); }}
        onPickStyle={pickOpeningStyle}
      />
      <ScanReviewSheet
        roomId={room.id}
        scan={room.room_scan}
        open={!viewLocked && scanSheet}
        onOpenChange={setScanSheetOpen}
        canAutoOpen={!viewLocked && roomReady && !studioTourActive}
        onReplaceFurniture={setOwnedReplace}
      />

      {explore && !showRender && <div className="fixed inset-x-2 bottom-[max(16px,env(safe-area-inset-bottom))] z-50 mx-auto flex w-fit max-w-[95vw] flex-wrap justify-center gap-1">
        {explore === "walk" && <>
          <button className={exploreButton} aria-label={t("renderExperience.back")} onClick={() => walk(-1)}>↓</button>
          <button className={exploreButton} aria-label={t("renderExperience.forward")} onClick={() => walk(1)}>↑</button>
        </>}
        <button className={exploreButton} aria-label={t("renderExperience.exit")} onClick={() => { walk(0); setExplore(null); pickView("overview"); }}>×</button>
        <button className={exploreButton} onClick={snapshotView}>{t("renderExperience.capture")}</button>
        <button className={exploreButton} onClick={() => {
          walk(0); setExplore(null); pickView("overview"); setRenderMode("gallery"); setShowRender(true);
        }}>{t("renderExperience.gallery")}</button>
      </div>}
      <RenderSheet
        flatRooms={aptRooms}
        still={still}
        onExplore={next => {
          setShowRender(false); setStill(null); setShowPanel(false); clearAllSelections(); closeRadial(); disarmOpening(); setSelectedWall(null);
          setViewStage("full"); setExplore(next); walk(0);
          if (next === "top") pickView("top");
          else { setCameraStation(null); setCameraListOpen(false); setPanorama(true); }
        }}
        open={showRender}
        onOpenChange={(open) => {
          setShowRender(open);
          if (!open) setStill(null);
          // A render made in the sheet adds to the count on the button.
          if (!open) void queryClient.invalidateQueries({ queryKey: ['renders', room.id] });
        }}
        roomId={room.id}
        mode={renderMode}
        canRender={panorama || !!still}
        initialSaved={savedRenders}
        roomType={menuRoomTypeNow}
        roomName={room.name}
      />
      <ViewStillSheet still={viewStill} onClose={closeViewStill} />

      {/* The room that would go through the tapped wall: its shape, drawn, and
          three numbers to change it by. */}
      <NewRoomSheet
        isOpen={!viewLocked && newRoomWall != null}
        side={newRoomWall?.side ?? null}
        defaultHeightMm={H * 1000}
        title={newRoomName}
        current={{ widthMm: W * 1000, depthMm: D * 1000, heightMm: H * 1000 }}
        busy={addingRoom}
        onClose={() => setNewRoomWall(null)}
        onConfirm={(dims, name) => {
          const wall = newRoomWall;
          if (!wall) return;
          setNewRoomWall(null);
          void createRoomThroughWall(wall, { ...dims, name: name ?? newRoomName });
        }}
      />
      {!viewLocked && <ThreeDOverlaySheets
        showAddSheet={showAddSheet}
        setShowAddSheet={setShowAddSheet}
        addSheetSection={addSheetSection}
        scanSwap={scanSwap}
        setScanSwap={setScanSwap}
        ownedReplace={ownedReplace}
        setOwnedReplace={setOwnedReplace}
        onOwnedReplaced={pickFurniture}
        setReplacedGhosts={setReplacedGhosts}
        elementsSheetOpen={elementsSheetOpen}
        setElementsSheetOpen={setElementsSheetOpen}
        pendingWindowSpot={pendingWindowSpot}
        setPendingWindowSpot={setPendingWindowSpot}
        wallGeom={wallGeom}
        computeOpeningRect={computeOpeningRect}
        addElement={addElement}
        setSelectedWall={setSelectedWall}
        showAiSheet={showAiSheet}
        setShowAiSheet={setShowAiSheet}
        onSave={onSave}
        roomId={room.id}
        aptId={aptId}
        roomType={menuRoomTypeNow}
        aiPin={aiPin}
        radial={radial}
        // In Montaj a wall tap is for a socket or a switch (kitchen QA 2026-11-18 K6).
        radialOpenOn={activePhase === "montaj" && radial?.surface === "wall" ? "elektr" : undefined}
        radialItems={(r) => tourRingItems(buildRadialItems(r, {
          phone: true,
          roomType: menuRoomTypeNow,
          setSelectedWall, setActivePhase: openPhasePanel, setShowPanel, createOpening,
          placeElectrical: placeElectricalAt,
          placeFixture: placeFixtureAt,
          nearestWall: (p) => nearestWallAlong(useRoomStore.getState().geometry, p)?.wallId ?? null,
          waterHeater: ringWaterHeater,
          mebel: ringMebel(),
          placeLight: placeLightAt,
          setCornice: (trim) => useRoomStore.getState().setDesignState({ cornice: trim }),
          setSkirting: (trim) => useRoomStore.getState().setDesignState({ skirting: trim }),
          setPlasterLayer: (mm) => useRoomStore.getState().setDesignState({ plaster: { thicknessMm: mm } }),
          restoreExistingFinish: {
            can: (target) => {
              const st = useRoomStore.getState();
              return canRestoreExistingFinish(st.designState, target, st.geometry.walls.map((w) => w.id));
            },
            run: (target) => useRoomStore.getState().restoreExistingFinish(target),
          },
          // Settings ride across a switch, as the panel does it: a border
          // width chosen for one profile is still what the room wants.
          setCeilingDesign: (id) => useRoomStore.getState().setDesignState({
            ceiling: { design: id, settings: useRoomStore.getState().designState.ceiling?.settings },
          }),
          wallpapers,
          applyWallpaper: (url, allWalls, widthCm, rapportCm) => applyWallpaperTo(r.wallId, url, allWalls, widthCm, rapportCm),
          currentWallpaperUrl: () => {
            const c = useRoomStore.getState().designState.wallCoverings;
            const cov = c[resolveTargetWall(r.wallId ?? null)] ?? c.ALL;
            return cov?.kind === 'texture' && cov.finish !== 'tile' ? cov.url : undefined;
          },
          applyWallTile: (size, face, allWalls) => applyWallTileTo(r.wallId, size, face, allWalls),
          shopFloorTiles,
          applyShopFloorTile: (m) => { void pickShopFloorTile(m); },
          shopWallTiles,
          applyShopWallTile: (m, allWalls) => { void applyShopWallTileTo(r.wallId, m, allWalls); },
          // Only where the wall's own side can be worked out — a slanted or
          // unidentifiable wall has no side to put a room through, and an
          // item that silently does nothing is worse than no item.
          addRoomThroughWall: (wallId) => {
            const wall = wallAnchorOf(geometry, wallId);
            if (wall) setNewRoomWall(wall);
          },
          applyWallColor: (hex, allWalls) =>
            useRoomStore.getState().setWallCovering(
              allWalls ? 'ALL' : resolveTargetWall(r.wallId ?? null),
              { kind: 'paint', color: hex },
            ),
          createWindowStyled,
          createDoorStyled,
          restyleOpening: (wallId, elId, styleId) => updateElement(wallId, elId, { styleId }),
          setFloorPattern: applyFloorPick,
        }))}
        closeRadial={closeRadial}
        dismissRadial={dismissRadial}
      />}
    </div>
  );
}
