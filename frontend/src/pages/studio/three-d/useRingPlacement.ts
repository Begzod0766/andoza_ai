import { useRef } from "react";
import type { TFunction } from "i18next";
import { nanoid } from "nanoid";
import type { FixtureSel } from "@/features/studio/fixtureSelection";
import { hangFromCeiling, hangOnWall, placeOnFloor, type MebelPick } from "@/features/studio/placeAt";
import { applyWallpaperRapport } from "@/features/studio/wallpaperRapport";
import { resolveTargetWall } from "@/components/studio/design-panel/shared";
import type { useToast } from "@/components/ui/Toast";
import type { Material } from "@/lib/api";
import { wallLightSpot } from "@/lib/wallLightSpot";
import { placementGeometry } from "@/features/studio/nextFurnitureSpot";
import { blockedCentreSpans, clearOfOpenings } from "@/lib/electricalClearance";
import { LIGHT_TYPES, type LightTypeId } from "@/lib/lightCatalog";
import { visibleStages, type PhaseKey } from "@/lib/phases";
import { fitDeviceHeightMm } from "@/lib/placement";
import { wallWalk } from "@/lib/plumbingRuns";
import { loadImageAspect, shopTextureUrl, shopWallTileCovering, wallpaperRepeatX } from "@/lib/shopSurfaceTexture";
import type { catalogRoomType } from "@/lib/roomType";
import { stageAfterPlacing, type ViewStage } from "@/lib/stageView";
import { wallTileCovering, type TileFace, type TileSize } from "@/lib/tileCatalog";
import { restylesExisting, windowSpotKey, type StyledWindow } from "@/lib/windowSpot";
import { windowStyleSize } from "@/lib/windowStyles";
import { useRoomStore, type PlacedElectrical } from "@/store/roomStore";
import { ELECTRICAL_DIMS } from "./constants";
import type { MebelRingContext } from "./mebelRing";
import type { RingFixture } from "./radialMenuItems";
import { dragToPositionMm } from "./TowelRails3D";
import type { useOpeningCreation } from "./useOpeningCreation";

type RoomStore = ReturnType<typeof useRoomStore.getState>;
type OpeningTools = ReturnType<typeof useOpeningCreation>;

/**
 * What the wall, floor and ceiling rings put in the room: sockets, fixtures, furniture, wallpaper,
 * tiles, windows, doors and lights. Split out of ThreeDPage.tsx — see that file's header comment
 * for the full picture.
 */
export function useRingPlacement(deps: {
  geometry: RoomStore["geometry"];
  W: number;
  D: number;
  H: number;
  stageRoomKind: ReturnType<typeof catalogRoomType>;
  wallGeom: OpeningTools["wallGeom"];
  computeOpeningRect: OpeningTools["computeOpeningRect"];
  addElement: RoomStore["addElement"];
  updateElement: RoomStore["updateElement"];
  setSelectedWall: (id: string | null) => void;
  setActivePhase: (phase: PhaseKey) => void;
  setViewStage: (stage: ViewStage) => void;
  openPhasePanel: (phase: PhaseKey) => void;
  selectLight: (id: string | null) => void;
  selectFurniture: (id: string | null) => void;
  selectFixture: (sel: FixtureSel) => void;
  ringCatalogFurniture: MebelRingContext["catalog"];
  ringUserFurniture: MebelRingContext["uploads"];
  t: TFunction;
  toast: ReturnType<typeof useToast>["toast"];
}) {
  const {
    geometry, W, D, H, stageRoomKind, wallGeom, computeOpeningRect, addElement, updateElement,
    setSelectedWall, setActivePhase, setViewStage, openPhasePanel, selectLight, selectFurniture, selectFixture,
    ringCatalogFurniture, ringUserFurniture, t, toast,
  } = deps;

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
    const state = useRoomStore.getState();
    const openings = geometry.walls.find(w => w.id === wallId)?.elements ?? [];
    const devices = state.electricals.filter(d => d.wallId === wallId).map(d => {
      const size = ELECTRICAL_DIMS[d.type] ?? { w: 0.1, h: 0.1 };
      return { position: d.positionMm - size.w * 500, width: size.w * 1000, sill_height: d.heightMm, height: size.h * 1000 };
    });
    const obstacles = [...openings, ...devices];
    const band = { widthMm, bottomMm: heightMm, topMm: heightMm + (dims?.h ?? 0.1) * 1000 };
    const positionMm = clearOfOpenings(alongMm, band, obstacles, lengthMm, margin);
    if (lengthMm < margin * 2 || blockedCentreSpans(obstacles, band).some(([a,b]) => positionMm > a && positionMm < b)) {
      toast({ variant: 'warning', title: t('studio.furn.no_device_space') });
      return;
    }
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
  /** The rings' «Mebel» source and actions. */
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

  /** The window the ring last made, so picking another style changes that one
   *  instead of adding a second window on top of it. */
  const lastStyledWindow = useRef<StyledWindow | null>(null);
  /** The same, for doors. */
  const lastStyledDoor = useRef<StyledWindow | null>(null);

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
    else if (t?.mount === 'wall') {
      const safe = wallLightSpot(placementGeometry(state), state.lights, light, t, state.ceilingHeight);
      if (!safe) { toast({ variant: 'warning', title: deps.t('studio.furn.no_wall_title', { name: deps.t(t.nameKey) }) }); return; }
      state.addLight(safe);
    } else state.addLight(light);
    openPhasePanel('chiroq');
  }

  return {
    placeElectricalAt, placeFixtureAt, ringMebel, applyWallpaperTo, applyWallTileTo, applyShopWallTileTo,
    createWindowStyled, createDoorStyled, placeLightAt,
  };
}
