import type { RadialItem } from "@/components/studio/SurfaceRadialMenu";
import { resolveTargetWall } from "@/components/studio/design-panel/shared";
import { applyFloorPick, pickShopFloorTile } from "@/features/studio/applyFloorPick";
import { canRestoreExistingFinish } from "@/lib/existingFinish";
import { nearestWallAlong } from "@/lib/furnitureMount";
import { wallAnchorOf, type WallAnchor } from "@/lib/newRoomFromWall";
import type { PhaseKey } from "@/lib/phases";
import type { StudioTourStepId } from "@/lib/studioTour";
import { useRoomStore } from "@/store/roomStore";
import { buildRadialItems, type RadialDeps } from "./radialMenuItems";
import type { useOpeningCreation } from "./useOpeningCreation";
import type { useRingPlacement } from "./useRingPlacement";
import type { useRingShopLists } from "./useRingShopLists";
import type { RadialState } from "./useSurfaceRadialMenu";

type RoomStore = ReturnType<typeof useRoomStore.getState>;

/** What the rings' items read and call on the page. */
export interface RingItemsContext extends ReturnType<typeof useRingPlacement>, ReturnType<typeof useRingShopLists> {
  studioTourActive: boolean;
  studioTourStep: StudioTourStepId | null;
  geometry: RoomStore["geometry"];
  menuRoomTypeNow: RadialDeps["roomType"];
  ringWaterHeater: boolean;
  setSelectedWall: (id: string | null) => void;
  openPhasePanel: (phase: PhaseKey) => void;
  setShowPanel: (open: boolean) => void;
  setNewRoomWall: (wall: WallAnchor) => void;
  createOpening: ReturnType<typeof useOpeningCreation>["createOpening"];
  updateElement: RoomStore["updateElement"];
}

/** The tour's furniture step keeps only the ring's «Mebel», without its panel: the step is about
 *  placing a piece, and a tile or a panel picked mid-tour would not be put back (the corner menu
 *  locked its other categories the same way). */
function tourRingItems(items: RadialItem[], { studioTourActive, studioTourStep }: RingItemsContext): RadialItem[] {
  if (!studioTourActive || studioTourStep !== "furniture") return items;
  return items
    .filter((i) => i.key === "mebel")
    .map((i) => ({ ...i, children: i.children?.filter((c) => c.key !== "mebel:panel" && c.key !== "sx:panel") }));
}

/**
 * The ring's items for the tapped surface, wired to the page. Split out of ThreeDPage.tsx — see
 * that file's header comment for the full picture.
 */
export function ringItems(r: NonNullable<RadialState>, ctx: RingItemsContext): RadialItem[] {
  const {
    geometry, menuRoomTypeNow, ringWaterHeater,
    setSelectedWall, openPhasePanel, setShowPanel, setNewRoomWall, createOpening, updateElement,
    placeElectricalAt, placeFixtureAt, placeLightAt, ringMebel, applyWallpaperTo, applyWallTileTo, applyShopWallTileTo,
    createWindowStyled, createDoorStyled, wallpapers, shopFloorTiles, shopWallTiles,
  } = ctx;
  return tourRingItems(buildRadialItems(r, {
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
  }), ctx);
}
