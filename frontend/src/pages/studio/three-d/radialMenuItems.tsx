import { RadialIcons, type RadialItem } from "@/components/studio/SurfaceRadialMenu";
import { textureThumbProps } from "@/lib/sharedWallTexture";
import { distinctTags } from "@/lib/catalogLabels";
import i18n from "@/i18n";
import type { PhaseKey } from "@/lib/phases";
import type { RadialState } from "./useSurfaceRadialMenu";
import { electricalCatalogFor } from "@/pages/studio/placement/constants";
import { requestPanelFocus } from "@/lib/panelFocus";
import { LIGHT_TYPES } from "@/lib/lightCatalog";
import { trimLabel, trimProfilesOf } from "@/lib/trimProfiles";
import { WINDOW_STYLES } from "@/lib/windowStyles";
import { WindowPreview } from "@/lib/windowPreview";
import { DOOR_STYLES } from "@/lib/doorStyles";
import { DoorPreview } from "@/lib/doorPreview";
import { PatternThumb, TrimThumb } from "@/components/studio/design-panel/FloorControls";
import { TileThumb } from "@/components/studio/TileThumb";
import {
  TILE_SIZES, TILE_FACES, TILE_PATTERN_ID, tileSettings, wallTileUrl,
  type TileSize, type TileFace,
} from "@/lib/tileCatalog";
import { FLOOR_PATTERN_DEFS, type FloorPatternSettings } from "@/lib/floorGeometry";
import { FLOOR_COLORS } from "./constants";
import { WALL_COLORS, wallColorName } from "@/lib/wallPalette";
import { CEILING_DESIGNS, type CeilingDesignId } from "@/lib/ceilingDesigns";
import { CeilingPreview } from "@/lib/ceilingPreview";
import { LightPreview } from "@/lib/lightPreview";
import { FaceplatePreview } from "@/lib/faceplatePreview";
import { Droplets, Heater, LayoutGrid, MoreHorizontal, Rows3, SlidersHorizontal, Square, Store, WashingMachine } from "lucide-react";
import { visibleStages } from "@/lib/phases";
import { catalogRoomType } from "@/lib/roomType";
import { splitForRoom, type RoomMenu } from "@/lib/roomMenus";
import { ceilingLampItems, ceilingMebelButton, mebelRingButton } from "./mebelRing";
import { wallpaperName } from "@/lib/wallpaperName";
import type { CatalogFurniture } from "@/lib/api";
import type { UserFurnitureEntry } from "@/store/types";
import { catalogPick, type MebelPick } from "@/features/studio/placeAt";
import { plumbingForRoom } from "@/lib/furnitureRoomFit";
import { fixtureDisplayName } from "@/lib/fixtureName";
import { PLASTER_LAYERS_MM } from "@/lib/plasterLayer";
import type { Material } from "@/lib/api/materials";
import { shopTileItems } from "./ringShopTiles";
import WallpaperGridSheet, { type GridWallpaper } from "@/components/studio/WallpaperGridSheet";
import { useLastChoiceStore } from "@/store/lastChoiceStore";

/** The ring's memory of the Oboy level: where a paper picked in the grid is noted, as a ring pick is. */
const OBOY_MEMORY = { surface: 'wall', trail: ['oboy'] } as const;

/**
 * The Oboy ring's middle button: the sheet of every paper (WallpaperGridSheet). One tap puts a paper on
 * this wall and closes the sheet and the ring; «Barcha devorlarga» puts the marked one — the paper on
 * this wall, or else the last paper picked, here or on the ring — on every wall.
 */
export function wallpaperGridAction(
  wallpapers: readonly GridWallpaper[],
  applyWallpaper: RadialDeps['applyWallpaper'],
  currentWallpaperUrl?: () => string | undefined,
): NonNullable<RadialItem['centreAction']> {
  const label = i18n.t('studio.radial.barcha_oboylar');
  const remember = (w: GridWallpaper) =>
    useLastChoiceStore.getState().remember(OBOY_MEMORY.surface, OBOY_MEMORY.trail, `wp:${w.id}`);
  const markedId = (): string | number | undefined => {
    const url = currentWallpaperUrl?.();
    const onWall = url ? wallpapers.find((w) => w.url === url) : undefined;
    if (onWall) return onWall.id;
    const last = useLastChoiceStore.getState().lastChoice(OBOY_MEMORY.surface, OBOY_MEMORY.trail);
    return last?.startsWith('wp:') ? wallpapers.find((w) => `wp:${w.id}` === last)?.id : undefined;
  };
  return {
    label,
    icon: <LayoutGrid size={20} strokeWidth={1.8} aria-hidden="true" />,
    sheet: ({ done, close }) => (
      <WallpaperGridSheet
        wallpapers={wallpapers}
        markedId={markedId()}
        onPick={(w) => { applyWallpaper(w.url, false, w.width_cm, w.rapport_cm); remember(w); done(); }}
        onPickAll={(w) => { applyWallpaper(w.url, true, w.width_cm, w.rapport_cm); remember(w); done(); }}
        onClose={close}
      />
    ),
  };
}

/** What the wall ring's Santexnika puts on the tapped wall (PR3, 2026-11-24). */
export type RingFixture = 'rail' | 'washer' | 'dish' | 'sink' | 'heater' | 'cold' | 'hot' | 'drain';

/**
 * The context actions offered by the surface radial ("aylana") menu for
 * each surface. Each opens the matching existing panel/sheet — the exact
 * wiring is easy to retarget later. Split out of ThreeDPage.tsx — see that
 * file's header comment for the full picture.
 */
export function buildRadialItems(r: NonNullable<RadialState>, deps: RadialDeps): RadialItem[] {
  const items = surfaceItems(r, deps);
  const menu: RoomMenu | null = r.surface === 'wall' || r.surface === 'floor' || r.surface === 'ceiling' ? r.surface : null;
  if (!menu) return items;
  // «Hozirgi holat» (spec 2026-12-10): a new pick sits over the room's old finish; one tap takes the pick
  // off and the old finish shows again. First, whatever the room type: it undoes the last decision.
  const restoreTarget = r.surface === 'floor' ? 'floor' : r.surface === 'wall' ? (r.wallId || 'ALL') : null;
  const restore: RadialItem[] = restoreTarget && deps.restoreExistingFinish?.can(restoreTarget) ? [{
    key: 'existing-finish', label: i18n.t('studio.existing_finish.current_state'),
    icon: r.surface === 'floor' ? RadialIcons.floor : RadialIcons.paint,
    closesMenu: true,
    onSelect: () => deps.restoreExistingFinish!.run(restoreTarget),
  }] : [];
  // The room's own buttons in front, the rest under one «Boshqalar», last (spec 2026-12-01). A room of
  // no known type keeps the ring as it was, with no «Boshqalar».
  const { front, rest } = splitForRoom(items, menu, deps.roomType);
  if (rest.length === 0) return [...restore, ...front];
  const label = i18n.t('studio.radial.boshqalar');
  return [...restore, ...front, {
    key: 'more', label, childLabel: label,
    icon: <MoreHorizontal size={20} strokeWidth={1.8} />,
    onSelect: () => {},
    children: rest,
  }];
}

type RadialDeps = {
    setSelectedWall: (id: string | null) => void;
    setActivePhase: (phase: PhaseKey) => void;
    setShowPanel: (show: boolean) => void;
    createOpening: (wallId: string, point: { x: number; y: number; z: number } | undefined, type: 'deraza' | 'eshik') => void;
    /** Drops a wall device at the tapped spot. Returns nothing — the menu
     *  closes either way. */
    placeElectrical: (wallId: string, point: { x: number; y: number; z: number } | undefined, type: string, heightMm: number) => void;
    /** Hangs a fixture where the ceiling was tapped. */
    placeLight: (point: { x: number; y: number; z: number } | undefined, type: string) => void;
    /** Runs a cornice profile round the whole room, or `null` to take it out. */
    setCornice: (trim: { id: string; heightMm: number; widthMm: number } | null) => void;
    /** Same, for the skirting. */
    setSkirting: (trim: { id: string; heightMm: number; widthMm: number } | null) => void;
    /** The wallpapers the design panel's Oboy tab lists — the same query, so
     *  one upload shows up in both. */
    wallpapers: { id: string | number; name: string; url: string; width_cm?: number | null; rapport_cm?: number | null }[];
    /**
     * Papers the tapped wall (or every wall, when none is picked).
     *
     * `allWalls` is the second tap of a double tap: a room is usually finished
     * in one paper, and doing the other three walls meant opening each one's
     * ring and finding the same swatch again.
     */
    /** `widthCm`: the paper's roll width, which sets its scale on the wall (lib/shopSurfaceTexture). */
    applyWallpaper: (url: string, allWalls?: boolean, widthCm?: number | null, rapportCm?: number | null) => void;
    /** The paper on the tapped wall now (its texture url), if it has one: the one «Barcha oboylar»'s
     *  «Barcha devorlarga» carries. Unset: the last paper picked instead. */
    currentWallpaperUrl?: () => string | undefined;
    /** Paints it a flat colour instead, with the same second-tap rule. */
    applyWallColor: (hex: string, allWalls?: boolean) => void;
    /** Tiles it, in the size and face picked off the ring. */
    applyWallTile: (size: TileSize, face: TileFace, allWalls?: boolean) => void;
    /** Opens the new-room sheet for the room that would go through this wall.
     *  Undefined where there is no apartment to grow — a shared view. */
    addRoomThroughWall?: (wallId: string) => void;
    /** Puts a window of that style where the wall was tapped, skipping the
     *  size-and-style sheet. */
    createWindowStyled: (wallId: string, point: { x: number; y: number; z: number } | undefined, styleId: string) => void;
    /** The same for a door, at the standard 900 x 2100. */
    createDoorStyled: (wallId: string, point: { x: number; y: number; z: number } | undefined, styleId: string) => void;
    /** Restyles an opening already in the wall — the leaf design of a door,
     *  the sash layout of a window. */
    restyleOpening: (wallId: string, elId: string, styleId: string) => void;
    /** Lays the floor: a material and the pattern it is laid in. */
    setFloorPattern: (floorType: 'parquet' | 'tile', patternId: string, settings: FloorPatternSettings) => void;
    /** Reshapes the ceiling, keeping whatever settings it already had. */
    setCeilingDesign: (id: CeilingDesignId) => void;
    /** The room's kind (lib/roomType effectiveRoomType): a kitchen's sockets go over the worktop. */
    roomType?: string;
    /** Puts a towel rail, a machine or a point on the tapped wall at the tapped spot, as a socket is, or
     *  switches the boiler on (PR3). Undefined where nothing can be placed: no Santexnika then. */
    placeFixture?: (wallId: string, point: { x: number; y: number; z: number } | undefined, what: RingFixture) => void;
    /** The room already has its boiler: it is not offered again. */
    waterHeater?: boolean;
    /** «Mebel» on the floor and wall rings (spec 2026-12-02): the models, and what picking one does —
     *  put it where the floor was tapped, or hang it where the wall was. Undefined: no «Mebel». */
    mebel?: {
      catalog: readonly CatalogFurniture[];
      uploads: readonly UserFurnitureEntry[];
      onFloor: (pick: MebelPick, point: { x: number; y: number; z: number }) => void;
      onWall: (pick: MebelPick, wallId: string, point: { x: number; y: number; z: number } | undefined) => void;
      /** A ceiling lamp (catalog `lampa`, `placement = 'shift'`) off the ceiling's «Chiroq»: hung over the tapped spot. */
      onCeiling?: (pick: MebelPick, point: { x: number; y: number; z: number } | undefined) => void;
    };
    /** A phone (useCompactStudio): it has no corner menu any more (owner, 2026-12-02, «Butunlay olib
     *  tashla»), so the few things only that menu had are on the rings — the catalog's plumbing (floor
     *  and wall «Santexnika»), the Jihozlar and Quvurlar panels, and the Mebel panel. A desktop ring is
     *  left as it was. */
    phone?: boolean;
    /** The wall nearest a floor point: where a machine or a rail picked from the floor's «Mebel» goes. */
    nearestWall?: (point: { x: number; y: number; z: number }) => string | null;
    /** The wall ring's «Suvoq» (phone QA 2026-12 K11): sets the plaster layer the estimate prices
     *  (designState.plaster). Undefined: no «Suvoq» on the ring. */
    setPlasterLayer?: (mm: number) => void;
    /** «Hozirgi holat» on the wall and floor rings (spec 2026-12-10): `can` says whether the target (a wall
     *  id, 'ALL' or 'floor') has an old finish under a new pick; `run` restores it. Undefined: no button. */
    restoreExistingFinish?: { can: (target: string) => boolean; run: (target: string) => void };
    /** The shops' approved floor tiles (plitka, pol), listed on the floor's «Kafel» after its stock
     *  sizes (2026-12-17), and what picking one does. Unset or not loaded yet: the sizes alone. */
    shopFloorTiles?: readonly Material[];
    applyShopFloorTile?: (m: Material) => void;
    /** The same for the wall's «Kafel» (plitka, devor): `allWalls` is the second tap. */
    shopWallTiles?: readonly Material[];
    applyShopWallTile?: (m: Material, allWalls?: boolean) => void;
};

function surfaceItems(r: NonNullable<RadialState>, deps: RadialDeps): RadialItem[] {
  const {
    setSelectedWall, setActivePhase, setShowPanel, createOpening,
    placeElectrical, placeLight, setCornice, wallpapers, applyWallpaper, applyWallColor, applyWallTile, addRoomThroughWall,
    createWindowStyled, createDoorStyled,
    setFloorPattern, setSkirting, setCeilingDesign, restyleOpening, roomType, placeFixture, waterHeater, mebel, phone, nearestWall,
    setPlasterLayer, shopFloorTiles, applyShopFloorTile, shopWallTiles, applyShopWallTile, currentWallpaperUrl,
  } = deps;
  const kind = catalogRoomType(roomType);
  /** A room with a Jihozlar stage (a bathroom, a kitchen): the only rooms with «Santexnika». */
  const hasJihozlar = visibleStages(kind).some((st) => st.key === 'jihozlar');
  const sxIcon = (I: typeof Droplets) => <I size={20} strokeWidth={1.8} />;
  /** A panel opened from the ring (phone): the ring closes, the panel opens at its stage. */
  const panelItem = (key: string, label: string, phase: PhaseKey): RadialItem => ({
    key, label, icon: <SlidersHorizontal size={20} strokeWidth={1.8} />, closesMenu: true,
    onSelect: () => { setActivePhase(phase); setShowPanel(true); },
  });
  /** «Demontaj» (phone QA 2026-12-06 #1): the old finish to strip is picked in the Demontaj panel, which
   *  nothing on a phone opened after #502. On the wall and the floor rings, under «Boshqalar». */
  const demontajItem = (): RadialItem => panelItem('demontaj', i18n.t('studio.lib.stage.demontaj'), 'demontaj');
  /** «Isitish» (phone QA 2026-12-07): the radiators are set in the Montaj panel, under the electrical points,
   *  and a phone reached them only through Elektr's last button. Its own wall button opens the panel at them. */
  const radiatorItem = (): RadialItem => ({
    key: 'radiator', label: i18n.t('studio.radial.isitish'), icon: <Heater size={20} strokeWidth={1.8} />,
    closesMenu: true,
    onSelect: () => { requestPanelFocus('radiator'); setActivePhase('montaj'); setShowPanel(true); },
  });
  /** The catalog's plumbing fixtures as ring buttons (phone): `place` puts the picked one. */
  const shopFixtures = (placement: 'any' | 'devor', place: (pick: MebelPick) => void): RadialItem[] => {
    const fixtures = plumbingForRoom(mebel?.catalog ?? [], kind)
      .filter((f) => placement === 'any' || f.placement === 'devor');
    // Same-named pieces (four «Oshxona rakovinasi», prod QA #453) are told apart by a size tag.
    const tags = distinctTags(fixtures, (f) => f.name_uz);
    return fixtures
      .map((f, i) => ({
        key: `sx:shop:${f.id}`,
        label: fixtureDisplayName(f.name_uz, i18n.t),
        ...(tags[i] ? { tag: tags[i] } : {}),
        icon: sxIcon(Store),
        ...(f.thumbnail_url ? { fill: <img src={f.thumbnail_url} alt="" loading="lazy" draggable={false} className="absolute inset-0 w-full h-full object-cover" /> } : {}),
        closesMenu: true,
        onSelect: () => place(catalogPick(f)),
      }));
  };

  /** The pieces a wall's Santexnika puts by the riser that a bathroom or kitchen also offers on the floor:
   *  a rail in a bathroom, a sink and a dishwasher in a kitchen, the machine, the boiler (once). */
  const machines = (): Array<[RingFixture, string, typeof Droplets]> => [
    ...(kind === 'hammom' ? [['rail', i18n.t('studio.santexnika.rail'), Rows3] as [RingFixture, string, typeof Droplets]] : []),
    ...(kind === 'oshxona' ? [['sink', i18n.t('studio.santexnika.sink'), Droplets], ['dish', i18n.t('studio.santexnika.dish'), Square]] as Array<[RingFixture, string, typeof Droplets]> : []),
    ['washer', i18n.t('studio.santexnika.washer'), WashingMachine],
    ...(waterHeater === true ? [] : [['heater', i18n.t('studio.santexnika.heater_short'), Heater] as [RingFixture, string, typeof Droplets]]),
  ];

  /** A bathroom's or kitchen's fixtures as the floor «Mebel»'s own pieces (owner, 2026-12-03, «Ha, bir xil
   *  qil»): the catalog's bath, toilet, basin with their pictures, put where the floor was tapped, then the
   *  machine, rail and boiler, on the wall nearest the tap. Phone and desktop alike, as Mebel is. */
  const floorFixtures = (): RadialItem[] => {
    if (!hasJihozlar || !mebel || !r.point) return [];
    const point = r.point;
    const wall = placeFixture && nearestWall ? nearestWall(point) : null;
    return [
      ...shopFixtures('any', (pick) => mebel.onFloor(pick, point)),
      ...(wall ? machines().map(([what, label, I]): RadialItem => ({
        key: `sx:${what}`, label, icon: sxIcon(I), closesMenu: true, onSelect: () => placeFixture!(wall, point, what),
      })) : []),
    ];
  };

  /** The ring's «Mebel» (spec 2026-12-02): floor pieces where the floor was tapped, wall pieces hung where
   *  the wall was. None when there is nothing of that kind to place. */
  const mebelButton = (placement: 'pol' | 'devor'): RadialItem[] => {
    if (!mebel) return [];
    if (placement === 'pol' && !r.point) return [];
    if (placement === 'devor' && !r.wallId) return [];
    const floorOfJihozlar = placement === 'pol' && hasJihozlar;
    return mebelRingButton(placement, {
      catalog: mebel.catalog, uploads: mebel.uploads, roomType,
      // The phone's floor ends its «Mebel» with the panel, as the corner menu's Mebel led to it.
      panel: phone && placement === 'pol' ? () => { setActivePhase('mebel'); setShowPanel(true); } : undefined,
      own: floorOfJihozlar ? floorFixtures() : undefined,
      // The Jihozlar panel beside its fixtures: free space and the hatch are warned about there.
      panels: floorOfJihozlar ? [panelItem('sx:panel', i18n.t('studio.radial.panel_jihozlar'), 'jihozlar')] : undefined,
      onPick: (pick) => (placement === 'pol' ? mebel.onFloor(pick, r.point!) : mebel.onWall(pick, r.wallId!, r.point)),
    });
  };

  /**
   * The plumbing a wall takes (PR3, 2026-11-24), as Elektr offers sockets: each goes on this wall at the
   * spot tapped, where the panel's buttons put it by the riser (QA: a rail always went on wall D). Only in a
   * room with a Jihozlar stage; a rail in a bathroom, a sink and a dishwasher in a kitchen, as the corner menu.
   */
  const santexnika = (): RadialItem[] => {
    if (!placeFixture || !r.wallId || !hasJihozlar) return [];
    const icon = sxIcon;
    const item = (what: RingFixture, label: string, I: typeof Droplets): RadialItem => ({
      // Closes the ring: the new piece is selected with its card where the ring stood (phone QA #392, 13).
      key: `sx:${what}`, label, icon: icon(I), closesMenu: true, onSelect: () => placeFixture(r.wallId!, r.point, what),
    });
    return [{
      key: 'santexnika', label: i18n.t('studio.radial.santexnika'), icon: icon(Droplets),
      childLabel: i18n.t('studio.radial.santexnika'),
      onSelect: () => {},
      children: [
        ...machines().map(([what, label, I]) => item(what, label, I)),
        item('cold', i18n.t('studio.santexnika.cold'), Droplets),
        item('hot', i18n.t('studio.santexnika.hot'), Droplets),
        item('drain', i18n.t('studio.santexnika.drain'), Droplets),
        // A phone's corner menu had these (2026-12-02): the wall-hung fixtures of the catalog, hung
        // where the wall was tapped, and the Jihozlar and Quvurlar panels.
        ...(phone ? [
          ...(mebel ? shopFixtures('devor', (pick) => mebel.onWall(pick, r.wallId!, r.point)) : []),
          panelItem('sx:pipes', i18n.t('studio.radial.panel_quvurlar'), 'quvurlar'),
          // Last, so it peeks on the ring before it is turned (lib/lastChoice ringStartOffset): the
          // bath, toilet and basin are added there (phone QA 2026-12-03 K5).
          panelItem('sx:panel', i18n.t('studio.radial.panel_jihozlar'), 'jihozlar'),
        ] : []),
      ],
    }];
  };

  /** Sends the user to the full panel — what a ring with nothing in it can
   *  still usefully offer, and where a new paper gets uploaded. */
  const openPaintPanel = (wallId: string | undefined) => {
    setSelectedWall(wallId ?? 'ALL');
    setActivePhase('boyoq');
    setShowPanel(true);
  };
  /** The paint panel, last in both Rang and Oboy (owner, 2026-12-01): the shop's wall paints are there,
   *  and the corner menu's Rang, a phone's only way to them, is gone. A nested ring never calls its
   *  parent's `onSelect`, so the way to the panel has to be a button of its own. */
  const paintPanelItem = (key: string): RadialItem => ({
    key, label: i18n.t('studio.radial.panel_boyoq'), icon: RadialIcons.add,
    closesMenu: true,
    onSelect: () => openPaintPanel(r.wallId),
  });

  if (r.surface === 'wall') {
    return [
      {
        // Paint and paper are two different decisions and now two buttons:
        // one ring of papers with a colour hidden among them was a list the
        // user had to scroll past to reach either.
        key: 'paint', label: i18n.t('studio.radial.rang'), icon: RadialIcons.paint,
        childLabel: i18n.t('studio.radial.rang'),
        onSelect: () => openPaintPanel(r.wallId),
        children: [...WALL_COLORS.map((hex) => ({
          key: `color:${hex}`,
          label: wallColorName(hex),
          icon: RadialIcons.paint,
          fill: <span className="absolute inset-0" style={{ background: hex }} />,
          onSelect: () => applyWallColor(hex),
          // Tap again and the whole room goes that colour.
          onSelectAll: () => applyWallColor(hex, true),
        })), paintPanelItem('paint:panel')],
      },
      {
        key: 'oboy', label: i18n.t('studio.radial.oboy'), icon: RadialIcons.wallpaper,
        childLabel: i18n.t('studio.radial.oboy'),
        onSelect: () => openPaintPanel(r.wallId),
        // Every paper at once, from the ring's middle (2026-12-17): the ring itself is unchanged.
        ...(wallpapers.length > 0 ? { centreAction: wallpaperGridAction(wallpapers, applyWallpaper, currentWallpaperUrl) } : {}),
        children: [
          ...wallpapers.map((w) => ({
            key: `wp:${w.id}`,
            label: wallpaperName(w.name, i18n.t('studio.radial.oboy')),
            icon: RadialIcons.wallpaper,
            fill: <img {...textureThumbProps(w.url)} alt="" loading="lazy" draggable={false}
              className="absolute inset-0 w-full h-full object-cover" />,
            onSelect: () => applyWallpaper(w.url, false, w.width_cm, w.rapport_cm),
            onSelectAll: () => applyWallpaper(w.url, true, w.width_cm, w.rapport_cm),
          })),
          // Where a paper is uploaded, and where the shop's paints are: with no paper yet it is the
          // ring's only button, rather than an empty ring.
          paintPanelItem('wp:panel'),
        ],
      },
      {
        // The same tiles the floor is laid in, run up the wall — a bathroom
        // or a kitchen is tiled, not papered, and until now the only way to
        // get a tile onto a wall was to photograph one and upload it as a
        // paper.
        key: 'wall-kafel', label: i18n.t('studio.radial.kafel'), icon: RadialIcons.floor,
        childLabel: i18n.t('studio.radial.kafel'),
        onSelect: () => {},
        children: [...TILE_SIZES.map((t) => ({
          key: `wall-kafel:${t.label}`,
          label: t.label,
          icon: RadialIcons.floor,
          fill: <TileThumb lengthCm={t.lengthCm} widthCm={t.widthCm} color={FLOOR_COLORS.tile} />,
          onSelect: () => {},
          // Size then face, exactly as the floor asks: they are two halves of
          // one tile.
          childLabel: t.label,
          children: TILE_FACES.map((face) => ({
            key: `wall-kafel:${t.label}:${face.slug}`,
            label: i18n.t(face.labelKey),
            icon: RadialIcons.floor,
            // The baked tile itself, joint and all — the preview IS what goes
            // on the wall.
            fill: <img src={wallTileUrl(t, face)} alt="" loading="lazy" draggable={false}
              className="absolute inset-0 w-full h-full object-cover" />,
            onSelect: () => applyWallTile(t, face),
            onSelectAll: () => applyWallTile(t, face, true),
          })),
        })),
          // The shops' wall tiles, after the stock sizes (2026-12-17): each laid at its own size.
          ...(applyShopWallTile
            ? shopTileItems(shopWallTiles, 'wall-kafel', (m) => applyShopWallTile(m), (m) => applyShopWallTile(m, true))
            : [])],
      },
      ...(setPlasterLayer ? [{
        // The plaster under every finish (phone QA 2026-12 K11): a wall tap offered paint,
        // paper and tile but no plaster, and the estimate had no plaster line. The layer
        // here is the estimate's; the shop products are in the Suvoq panel.
        key: 'suvoq', label: i18n.t('studio.lib.stage.suvoq'), icon: RadialIcons.paint,
        childLabel: i18n.t('studio.dp.suvoq_layer'),
        onSelect: () => {},
        children: [...PLASTER_LAYERS_MM.map((mm) => ({
          key: `suvoq:${mm}`,
          label: i18n.t('studio.dp.suvoq_layer_mm', { mm }),
          icon: RadialIcons.paint,
          closesMenu: true,
          onSelect: () => setPlasterLayer(mm),
        })), panelItem('suvoq:panel', i18n.t('studio.dp.shop_plaster'), 'suvoq')],
      } satisfies RadialItem] : []),
      // The putty coat over the plaster (phone QA 2026-12-07): its panel was opened by nothing on a phone. Next to
      // «Suvoq», the coat it goes on; it has no thickness to pick, so the button opens the panel itself.
      panelItem('shpaklovka', i18n.t('studio.lib.stage.shpaklovka'), 'shpaklovka'),
      {
        // Window styles, straight from the ring. The sheet that asked for
        // width, height, style and colour is still there for a window that
        // needs to be exact — this is for the common case.
        key: 'window', label: i18n.t('studio.radial.oyna'), icon: RadialIcons.window,
        childLabel: i18n.t('studio.radial.oyna'),
        onSelect: () => { if (r.wallId) createOpening(r.wallId, r.point, 'deraza'); },
        children: [
          ...WINDOW_STYLES.map((st) => ({
            key: `win:${st.id}`,
            label: i18n.t(st.labelKey),
            icon: RadialIcons.window,
            // The layout IS the style, so the preview draws it: frame,
            // mullions, glass, and a handle on the sashes that open. One grid
            // icon against all eighteen told the user nothing.
            fill: <WindowPreview style={st} />,
            onSelect: () => { if (r.wallId) createWindowStyled(r.wallId, r.point, st.id); },
          })),
          {
            key: 'win:custom', label: i18n.t('studio.radial.olchamli'), icon: RadialIcons.add,
            closesMenu: true,
            onSelect: () => { if (r.wallId) createOpening(r.wallId, r.point, 'deraza'); },
          },
        ],
      },
      {
        // The leaf designs, as the windows do it: a door is 900 x 2100
        // whatever style it wears, so the only question the ring has to ask
        // is which one.
        key: 'door', label: i18n.t('studio.radial.eshik'), icon: RadialIcons.door,
        childLabel: i18n.t('studio.radial.eshik'),
        onSelect: () => { if (r.wallId) createOpening(r.wallId, r.point, 'eshik'); },
        children: DOOR_STYLES.map((st) => ({
          key: `door:${st.id}`,
          label: st.label,
          icon: RadialIcons.door,
          fill: <DoorPreview styleId={st.id} />,
          onSelect: () => { if (r.wallId) createDoorStyled(r.wallId, r.point, st.id); },
        })),
      },
      ...(addRoomThroughWall && r.wallId ? [{
        // The flat grows through the wall you are looking at. The four "+"
        // buttons in the top-down view ask the same question, but they ask it
        // from above and hand off to the wizard; standing inside the room, the
        // wall itself already says which side, so the only thing left to ask
        // is how big — which the sheet does, with a drawing.
        key: 'new-room', label: i18n.t('studio.radial.yangi_xona'), icon: RadialIcons.add,
        closesMenu: true,
        onSelect: () => addRoomThroughWall(r.wallId!),
      }] : []),
      {
        // Sockets and switches belong to a wall and to a spot on it, which is
        // exactly what a wall tap already knows — so they are offered here
        // rather than from the corner menu, which knew neither.
        key: 'elektr', label: i18n.t('studio.radial.elektr'), icon: RadialIcons.socket,
        childLabel: i18n.t('studio.radial.elektr'),
        onSelect: () => {},
        children: [...electricalCatalogFor(roomType).map((entry) => ({
          key: `el:${entry.key}`,
          label: entry.label(),
          icon: RadialIcons.socket,
          // Each fitting drawn face-on, from the same range the 3D ones are
          // modelled on: one socket icon repeated told the user nothing.
          fill: <FaceplatePreview type={entry.type} />,
          onSelect: () => { if (r.wallId) placeElectrical(r.wallId, r.point, entry.type, entry.height); },
        })), {
          // The Montaj panel, the list of what was put on (QA #345): it was the corner menu's, which a
          // room of known type no longer shows (spec 2026-12-01).
          key: 'montaj:panel', label: i18n.t('studio.radial.panel_montaj'), icon: RadialIcons.add,
          closesMenu: true,
          onSelect: () => { setActivePhase('montaj'); setShowPanel(true); },
        }],
      },
      ...mebelButton('devor'),
      radiatorItem(),
      ...santexnika(),
      demontajItem(),
    ];
  }
  // A door or a window tapped in the room offers the designs it could be —
  // the same sheets the wall ring hangs a new one from, but changing THIS
  // opening rather than making another. Tapping the thing is how the user
  // says which one they mean.
  if (r.surface === 'door') {
    return DOOR_STYLES.map((st) => ({
      key: `door:${st.id}`,
      label: st.label,
      icon: RadialIcons.door,
      fill: <DoorPreview styleId={st.id} />,
      onSelect: () => { if (r.wallId && r.elId) restyleOpening(r.wallId, r.elId, st.id); },
    }));
  }

  if (r.surface === 'window') {
    return WINDOW_STYLES.map((st) => ({
      key: `win:${st.id}`,
      label: i18n.t(st.labelKey),
      icon: RadialIcons.window,
      fill: <WindowPreview style={st} />,
      onSelect: () => { if (r.wallId && r.elId) restyleOpening(r.wallId, r.elId, st.id); },
    }));
  }

  // A trim run tapped in the room offers the profiles it could be. There is
  // no submenu: the user already said which run they mean by tapping it, so
  // the ring goes straight to the choice, scrolling through the whole sheet.
  if (r.surface === 'skirting' || r.surface === 'cornice') {
    const kind = r.surface
    return [
      // Taking the run out is one of the choices: a room can have no cornice,
      // and a user who added one needs a way back.
      {
        key: `${kind}:none`,
        label: i18n.t('studio.radial.yoq'),
        icon: RadialIcons.none,
        onSelect: () => (kind === 'cornice' ? setCornice : setSkirting)(null),
      },
      ...trimProfilesOf(kind).map((def) => ({
        key: `${kind}:${def.id}`,
        label: trimLabel(def),
        icon: kind === 'cornice' ? RadialIcons.cornice : RadialIcons.floor,
        fill: <TrimThumb def={def} />,
        onSelect: () => (kind === 'cornice' ? setCornice : setSkirting)({
          id: def.id,
          heightMm: def.defaultHeightMm,
          widthMm: def.defaultWidthMm,
        }),
      })),
    ]
  }

  if (r.surface === 'ceiling') {
    return [
      {
        // The fixtures themselves, in the ring, rather than a jump to the
        // panel: a ceiling tap already says where the light goes, and sending
        // the user to a panel threw that away and made them place it again.
        key: 'light', label: i18n.t('studio.radial.chiroq'), icon: RadialIcons.light,
        childLabel: i18n.t('studio.radial.chiroq'),
        onSelect: () => {},
        children: [...LIGHT_TYPES.map((t): RadialItem => ({
          key: `light:${t.id}`,
          label: i18n.t(t.nameKey),
          icon: RadialIcons.light,
          // Drawn in elevation: the catalogue's emoji were labels, not
          // pictures, and three of them read as the same blob at this size.
          fill: <LightPreview typeId={t.id} />,
          onSelect: () => placeLight(r.point, t.id),
        })),
          // Then the catalog's ceiling lamps (a chandelier, a pendant) and the uploads marked «Shift»:
          // a ceiling tap says where they hang, as it does for the fixtures.
          ...(mebel?.onCeiling
            ? ceilingLampItems({ catalog: mebel.catalog, uploads: mebel.uploads, onPick: (pick) => mebel.onCeiling!(pick, r.point) })
            : []),
        ],
      },
      // The catalog's ceiling pieces that are not lamps (an island hood), hung over the tapped spot.
      ...(mebel?.onCeiling
        ? ceilingMebelButton({ catalog: mebel.catalog, roomType, onPick: (pick) => mebel.onCeiling!(pick, r.point) })
        : []),
      {
        // The cornice belongs to the ceiling edge, so it is offered from the
        // ceiling tap as well as the corner menu. Each profile shows the
        // catalogue's own section drawing, filling the button — a moulding is
        // picked by looking at it, and the flat silhouette this used to show
        // threw away the milled detail that tells the profiles apart.
        key: 'karniz', label: i18n.t('studio.radial.karniz'), icon: RadialIcons.cornice,
        childLabel: i18n.t('studio.radial.karniz'),
        onSelect: () => {},
        children: [{
          key: 'cornice:none',
          label: i18n.t('studio.radial.yoq'),
          icon: RadialIcons.none,
          onSelect: () => setCornice(null),
        }, ...trimProfilesOf('cornice').map((def) => ({
          key: `cornice:${def.id}`,
          label: trimLabel(def),
          icon: RadialIcons.cornice,
          fill: <TrimThumb def={def} />,
          // Picking a profile adopts its own catalogue sizes, the same thing
          // the panel's picker and the corner menu do.
          onSelect: () => setCornice({
            id: def.id,
            heightMm: def.defaultHeightMm,
            widthMm: def.defaultWidthMm,
          }),
        }))],
      },
      {
        // The profiles themselves, drawn in section — the same little diagrams
        // the design panel shows. No names under them: the shape of a ceiling
        // is what is being chosen, and a label is noise beside the drawing.
        key: 'ceiling', label: i18n.t('studio.radial.shift_turi'), icon: RadialIcons.ceiling,
        childLabel: i18n.t('studio.radial.shift_turi'),
        onSelect: () => {},
        // The shape, then the panel (phone QA 2026-12-07): a stretch ceiling's film, the drop, the border
        // and the cove light are set in the Bo'yoq panel's «Shift», which a phone reached only through a
        // wall's Rang and that panel's chips once #502 took the docked panel away.
        children: [
          ...CEILING_DESIGNS.map((cd) => ({
            key: `ceil:${cd.id}`,
            label: i18n.t(cd.labelKey),
            icon: RadialIcons.ceiling,
            fill: <CeilingPreview designId={cd.id} className="w-full h-full" />,
            hideLabel: true,
            onSelect: () => setCeilingDesign(cd.id),
          })),
          {
            key: 'ceiling:panel', label: i18n.t('studio.radial.panel_shift'), icon: RadialIcons.add,
            closesMenu: true,
            onSelect: () => { setSelectedWall('CEILING'); setActivePhase('boyoq'); setShowPanel(true); },
          },
        ],
      },
    ];
  }
  // floor — the two materials a floor is, the floor's furniture, the skirting and the panel. "Narsa" (the
  // add sheet) and "Rang" (the finish panel) were removed at the user's request; furniture came back as
  // «Mebel», which puts the piece where the floor was tapped (owner, 2026-12-02).
  return [
    {
      // The laying patterns, previewed with the real geometry the floor is
      // built from — the same drawings the design panel and the corner menu
      // show, so a pattern is recognisable wherever it is picked.
      key: 'parket', label: i18n.t('studio.radial.parket'), icon: RadialIcons.floor,
      childLabel: i18n.t('studio.radial.parket'),
      onSelect: () => {},
      children: FLOOR_PATTERN_DEFS.map((def) => ({
        key: `parket:${def.id}`,
        label: i18n.t(def.labelKey),
        icon: RadialIcons.floor,
        fill: <PatternThumb def={def} color={FLOOR_COLORS.parquet} />,
        // No overrides: the pattern's own sizes, arris and tone variation are
        // what it is laid with.
        onSelect: () => setFloorPattern('parquet', def.id, {}),
      })),
    },
    {
      // Tile is the same stack bond every time — what is actually being
      // chosen is the tile, so these are sizes rather than patterns, and each
      // previews the same square of floor so a bigger tile reads as bigger.
      key: 'kafel', label: i18n.t('studio.radial.kafel'), icon: RadialIcons.floor,
      childLabel: i18n.t('studio.radial.kafel'),
      onSelect: () => {},
      children: [...TILE_SIZES.map((t) => ({
        key: `kafel:${t.label}`,
        label: t.label,
        icon: RadialIcons.floor,
        fill: <TileThumb lengthCm={t.lengthCm} widthCm={t.widthCm} color={FLOOR_COLORS.tile} />,
        onSelect: () => {},
        // A size leads on to the face: both belong to the same tile, and
        // picking one without the other is not a choice anyone makes.
        childLabel: t.label,
        children: TILE_FACES.map((face) => ({
          // Keyed by the face's slug rather than its image path, because the
          // ring remembers the last face by this key and re-opens turned to
          // it (see `lib/lastChoice.ts`): a key that carries a media URL goes
          // stale the moment that image moves, and the user's choice would be
          // quietly forgotten.
          key: `kafel:${t.label}:${face.slug}`,
          label: i18n.t(face.labelKey),
          icon: RadialIcons.floor,
          fill: face.url
            ? <img {...textureThumbProps(face.url)} alt="" loading="lazy" draggable={false}
                className="absolute inset-0 w-full h-full object-cover" />
            : <TileThumb lengthCm={t.lengthCm} widthCm={t.widthCm} color={FLOOR_COLORS.tile} />,
          onSelect: () => setFloorPattern('tile', TILE_PATTERN_ID, tileSettings(t, face)),
        })),
      })),
        // The shops' floor tiles, after the stock sizes (2026-12-17): a seller's tile was only in the
        // Pol panel, listed once the floor was already tile. One tap makes the floor tile and lays it.
        ...(applyShopFloorTile ? shopTileItems(shopFloorTiles, 'kafel', applyShopFloorTile) : [])],
    },
    ...mebelButton('pol'),
    {
      // The skirting, as its own ring offers it (owner, 2026-12-01): with none yet (before the Pol stage,
      // or after «Yo'q») there was nothing to tap, and the corner menu's Plintus is gone.
      key: 'skirting', label: i18n.t('studio.shared.plintus'), icon: RadialIcons.floor,
      childLabel: i18n.t('studio.shared.plintus'),
      onSelect: () => {},
      children: [{
        key: 'skirting:none',
        label: i18n.t('studio.radial.yoq'),
        icon: RadialIcons.none,
        onSelect: () => setSkirting(null),
      }, ...trimProfilesOf('skirting').map((def) => ({
        key: `skirting:${def.id}`,
        label: trimLabel(def),
        icon: RadialIcons.floor,
        fill: <TrimThumb def={def} />,
        onSelect: () => setSkirting({ id: def.id, heightMm: def.defaultHeightMm, widthMm: def.defaultWidthMm }),
      }))],
    },
    {
      // The Pol panel (mobile QA 2026-11-18 #5): the heated floor and the shop's floors are there, and a
      // phone had no way to it from the floor. Not "Rang" or "Narsa", which stay out (the user's call).
      key: 'floor:panel', label: i18n.t('studio.radial.panel_pol'), icon: RadialIcons.add,
      closesMenu: true,
      onSelect: () => { setActivePhase('pol'); setShowPanel(true); },
    },
    demontajItem(),
  ];
}
