import type { CatalogFurniture, PublicRoom } from "@/lib/api";
import { FURNITURE_CATALOG } from "@/lib/furnitureCatalog";
import { doorModelId } from "@/lib/doorModel";
import { isHidden } from "@/lib/ownedItems";
import { useRoomStore, type PlacedFurniture } from "@/store/roomStore";

const builtIns = new Map(FURNITURE_CATALOG.map(model => [model.id, model.modelPath]));

export function visiblePlacements(data: PublicRoom): PlacedFurniture[] {
  const items = data.state?.furniture;
  return Array.isArray(items)
    ? items.filter(item => typeof item?.furniture_id === "string" && !isHidden(item))
    : [];
}

export function needsSharedCatalog(data: PublicRoom): boolean {
  return visiblePlacements(data).some(item => !builtIns.has(item.furniture_id))
    || !!data.geometry?.walls?.some(w => w.elements?.some(e =>
      typeof e.style_id === 'string' && !!doorModelId(e.style_id),
    ));
}

/** Resolve only built-ins and approved public models. A placement is not a trusted
 * source of URLs and must never resolve against the visitor's private uploads. */
export function sharedModels(data: PublicRoom, catalog: CatalogFurniture[]) {
  const urls = new Map(builtIns);
  for (const row of catalog) if (row.glb_url) urls.set(row.id, row.glb_url);
  return visiblePlacements(data).map(item => ({ item, url: urls.get(item.furniture_id) }));
}

/**
 * RoomScene, FurnitureItem and PlacedLights use the studio store. Keep its previous
 * state, undo stack and draft untouched while a share is on screen. Writing the
 * visitor's draft back into storage on exit would overwrite edits from other tabs.
 */
export function enterSharedRoom(data: PublicRoom, catalog: CatalogFurniture[]) {
  const visitor = useRoomStore.getState();
  const history = useRoomStore.temporal.getState();
  const storage = useRoomStore.persist.getOptions().storage;
  const restore = () => {
    useRoomStore.setState(visitor, true);
    useRoomStore.temporal.setState(history, true);
    useRoomStore.persist.setOptions({ storage });
  };
  useRoomStore.persist.setOptions({
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
  history.pause();
  try {
    visitor.resetRoom();
    visitor.setCatalogFurniture(catalog);
    visitor.loadDraftState({
      designState: data.state?.designState,
      furniture: visiblePlacements(data),
      electricals: data.state?.electricals,
      lights: data.state?.lights,
      washers: data.state?.washers,
      towelRails: data.state?.towelRails,
      plumbingRiser: data.state?.plumbingRiser,
    });
    // Same order as StudioPage. A draft has defaults for name, ceiling and
    // geometry and strips out openings, so the server's room must win last.
    visitor.loadRoom({
      name: data.name,
      room_type: data.room_type,
      ceiling_h: data.ceiling_h,
      geometry: data.geometry as Parameters<typeof visitor.loadRoom>[0]["geometry"],
      surfaces: data.surfaces,
    });
    useRoomStore.setState({ viewStage: 'full', plumbingStage: false, plumbingDrag: false });
  } catch (error) {
    restore();
    throw error;
  }
  return restore;
}
