/**
 * The corner arc menu's categories — on a tablet-wide browser only since 2026-12-02: the phone has no
 * corner menu (owner: «Butunlay olib tashla»), its items are on the floor, wall and ceiling rings
 * (pages/studio/three-d/cornerItemsOnRings.test). Built from the same sources the
 * design panel reads — not from the "Buyum qo'shish" sheet.
 *
 *   Mebel  → the model picker's inventory: your uploads + the do'kon catalog
 *            (MebelSection's `allCatalogEntries`), followed by the same four
 *            grouped into the same four rooms the "Buyum qo'shish" sheet
 *            offers as chips, plus your own uploads — the whole catalog in
 *            one arc is a long scroll when the user knows they want a bed
 *   Rang   → the shared wallpaper library (DesignPanel's `listWallpapers`)
 *   Chiroq → the fixture palette (LightPanel's `LIGHT_TYPES`)
 *
 * Picking one does exactly what its panel does: place the model, apply the
 * wallpaper to the selected wall, drop the fixture in the room. Those are all
 * store writes, which is how MebelSection and LightPanel already work — the
 * room's own Saqlash persists them.
 */
import { useMemo } from 'react'
import { fixtureDisplayName } from "@/lib/fixtureName";
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { nanoid } from 'nanoid'
import { Sofa, Lightbulb, Wallpaper, Grid3x3, Ruler, Frame, BedDouble, ChefHat, Bath, Upload, Ban, Plus, Store, Droplets, SlidersHorizontal, Plug, Rows3, WashingMachine, Heater, Square } from 'lucide-react'
import { FurnitureSymbol, LightSymbol } from '@/lib/catalogIcons'
import { useRoomStore } from '@/store/roomStore'
import { listWallpapers, type Wallpaper as WallpaperEntry } from '@/lib/api'
import { LIGHT_TYPES } from '@/lib/lightCatalog'
import { FLOOR_PATTERN_DEFS, type FloorPatternId, type FloorPatternSettings } from '@/lib/floorGeometry'
import { FLOOR_COLORS } from '@/pages/studio/three-d/constants'
import { TILE_SIZES, TILE_FACES, TILE_PATTERN_ID, tileSettings } from '@/lib/tileCatalog'
import { TileThumb } from '@/components/studio/TileThumb'
import { trimLabel, trimProfilesOf, type TrimProfileDef } from '@/lib/trimProfiles'
import { PatternThumb, TrimThumb } from '@/components/studio/design-panel/FloorControls'
import { nextLightPositionMm } from '@/lib/placement'
import { nextFurnitureSpot } from './nextFurnitureSpot'
import { resolveTargetWall } from '@/components/studio/design-panel/shared'
import type { ArcCategory, ArcItem } from '@/components/studio/QuarterArcMenu'
import { catalogLamps, mebelForRoom, plumbingForRoom } from '@/lib/furnitureRoomFit'
import { addFromCorner, catalogPick, uploadPick } from './placeAt'
import { catalogRoomType, effectiveRoomType } from '@/lib/roomType'
import { visibleStages } from '@/lib/phases'
import { wallpaperName } from '@/lib/wallpaperName'

export interface ArcCategoriesDeps {
  /** Which wall a picked wallpaper lands on — the viewport's current pick,
   *  same as the design panel uses, falling back to every wall. */
  selectedWall: string | null
  /** Opens the full panel for a category the arc can only show a slice of. */
  openPanelAt: (phase: 'boyoq' | 'chiroq' | 'mebel' | 'quvurlar' | 'jihozlar' | 'pol' | 'montaj') => void
  /** Says why a pick did nothing (no wall had room for a machine or a rail): the page's toast. */
  notify?: (message: string) => void
}

/** The catalog room each furniture ring stands for. */
const RING_ROOM: Record<string, string> = {
  'room:mehmonxona': 'mehmonxona', 'room:oshxona': 'oshxona', 'room:yotoqxona': 'yotoqxona', 'room:vanna': 'hammom',
}

/** The room's own ring first, the rest in their usual order. */
function ownRoomFirst(rings: ArcItem[], roomKind: string | undefined): ArcItem[] {
  const own = rings.findIndex((r) => RING_ROOM[r.key] === roomKind)
  return own <= 0 ? rings : [rings[own], ...rings.slice(0, own), ...rings.slice(own + 1)]
}

export function useArcCategories({ selectedWall, openPanelAt, notify }: ArcCategoriesDeps): ArcCategory[] {
  // `t` changes with the language, so the memo below rebuilds the labels.
  const { t } = useTranslation()
  const userFurniture = useRoomStore((s) => s.userFurniture)
  const catalogFurniture = useRoomStore((s) => s.catalogFurniture)
  const furniture = useRoomStore((s) => s.furniture)
  // The room's own kind (or the guess from its name): its furniture ring comes first.
  const roomTypeKnown = effectiveRoomType(useRoomStore((s) => s.roomType), useRoomStore((s) => s.name))
  const roomKind = catalogRoomType(roomTypeKnown)
  const lights = useRoomStore((s) => s.lights)
  const geometry = useRoomStore((s) => s.geometry)
  const placeFurniture = useRoomStore((s) => s.placeFurniture)
  const addLight = useRoomStore((s) => s.addLight)
  const setWallCovering = useRoomStore((s) => s.setWallCovering)
  const setDesignState = useRoomStore((s) => s.setDesignState)
  const floorType = useRoomStore((s) => s.designState.floorType)
  const floorTexture = useRoomStore((s) => s.designState.floorTexture)
  const floorPattern = useRoomStore((s) => s.designState.floorPattern)
  const waterHeater = useRoomStore((s) => s.designState.waterHeater)
  const addTowelRail = useRoomStore((s) => s.addTowelRail)
  const addWasher = useRoomStore((s) => s.addWasher)
  const addDishwasher = useRoomStore((s) => s.addDishwasher)
  const addKitchenSink = useRoomStore((s) => s.addKitchenSink)

  // The same query key and scope the design panel's Oboy tab uses, so the two
  // share one cache entry and an upload made in the panel shows up here with
  // no extra request.
  const { data: wallpapers = [] } = useQuery<WallpaperEntry[]>({
    queryKey: ['wallpapers', 'oboy'],
    queryFn: () => listWallpapers({ kind: 'oboy' }),
    staleTime: 60_000,
  })

  return useMemo(() => {
    const uploads: ArcItem[] = [
      ...userFurniture.map((e) => ({
        key: `user:${e.id}`,
        label: e.name,
        icon: <FurnitureSymbol emoji={e.emoji} size={19} strokeWidth={1.8} />,
        imageUrl: e.thumbnailUrl,
        // A wall model is hung on the picked wall (spec 2026-12-02), a ceiling one from the ceiling; the
        // rest are put as they always were.
        onSelect: () => (e.placement === 'devor' || e.placement === 'shift'
          ? addFromCorner(uploadPick(e), selectedWall)
          : placeFurniture({
              id: nanoid(),
              furniture_id: e.id,
              ...nextFurnitureSpot({ name: e.name, category: e.category, sizeM: e.sizeM }),
            })),
      })),
    ]

    /** The catalog rows for one room, the way the sheet scopes them: a model
     *  with no room of its own (a rug, a TV) belongs in every room. Lamps are
     *  left out — they have their own category — and so are the plumbing
     *  fixtures (a bath, a shower, a basin): they are Jihozlar's, and the
     *  bathroom's ring showed them twice (owner, 2026-12-01). */
    const modelsForRoom = (roomTypeKey: string): ArcItem[] =>
      // The room's own models by what its kind is furnished with (phone QA 2026-12, K1).
      mebelForRoom(catalogFurniture, roomTypeKey, roomTypeKey === roomKind ? roomTypeKnown : undefined)
        .map((f) => ({
          key: `shop:${roomTypeKey}:${f.id}`,
          label: f.name_uz,
          icon: <Store size={19} strokeWidth={1.8} />,
          imageUrl: f.thumbnail_url ?? undefined,
          // A wall piece is hung on the picked wall, else the first with room, 150 cm up (spec 2026-12-02).
          onSelect: () => { addFromCorner(catalogPick(f), selectedWall) },
        }))

    const papers: ArcItem[] = wallpapers.map((w) => ({
      key: `wp:${w.id}`,
      label: wallpaperName(w.name, t('studio.radial.oboy')),
      imageUrl: w.url,
      onSelect: () => setWallCovering(resolveTargetWall(selectedWall), {
        // The design panel's own default mapping: repeatX is tiles per metre,
        // so 1.0 is a 100 cm x 100 cm sheet, undistorted.
        kind: 'texture', url: w.url, color: '#ffffff',
        repeatX: 1.0, repeatY: 1.0, offsetX: 0, offsetY: 0, rotation: 0,
      }),
    }))

    const fixtures: ArcItem[] = [...LIGHT_TYPES.map((lt): ArcItem => ({
      key: `light:${lt.id}`,
      label: t(lt.nameKey),
      icon: <LightSymbol type={lt.id} size={19} strokeWidth={1.8} />,
      onSelect: () => addLight({
        id: nanoid(),
        type: lt.id,
        ...nextLightPositionMm(geometry, lights),
        ...(lt.mount === 'wall' ? { wallId: 'A' as const } : {}),
      }),
    })),
    // Then the catalog's lamps: a chandelier hung from the middle of the ceiling, a bra on the picked
    // wall, as the rings hang them (placeAt addFromCorner).
    ...[...catalogLamps(catalogFurniture, 'shift'), ...catalogLamps(catalogFurniture, 'devor')]
      .map((f): ArcItem => ({
        key: `shop:lampa:${f.id}`,
        label: f.name_uz,
        icon: <Store size={19} strokeWidth={1.8} />,
        imageUrl: f.thumbnail_url ?? undefined,
        onSelect: () => { addFromCorner(catalogPick(f), selectedWall) },
      }))]

    // Pol — the two materials a floor is, as the surface ring offers them:
    // Parket leads to the laying patterns, Kafel to a tile size and then its
    // face. Each pattern is previewed with the real geometry the floor will be
    // built from, exactly as the design panel draws them.
    const baseColor = FLOOR_COLORS[floorType] ?? FLOOR_COLORS.parquet
    const carriedTexture = floorPattern?.settings?.textureUrl ?? floorTexture ?? null
    const patterns: ArcItem[] = FLOOR_PATTERN_DEFS.map((def) => ({
      key: `pol:${def.id}`,
      label: t(def.labelKey),
      fill: <PatternThumb def={def} color={baseColor} textureUrl={carriedTexture} />,
      onSelect: () => {
        // The panel's own rule: take the pattern's own numbers — its plank
        // sizes, its arris, its tone variation — and carry over only a floor
        // image, which is a choice about the wood rather than the laying.
        const kept: FloorPatternSettings = {}
        if (carriedTexture) kept.textureUrl = carriedTexture
        setDesignState({ floorPattern: { id: def.id as FloorPatternId, settings: kept }, floorConfigured: true })
      },
    }))

    /** Plintus and Karniz differ only in which run of trim they write. */
    const trimItems = (kind: 'skirting' | 'cornice'): ArcItem[] => [
      // Taking the run out is one of the choices: a room can have no cornice,
      // and a user who added one needs a way back.
      {
        key: `${kind}:none`,
        label: t('studio.radial.yoq'),
        icon: <Ban size={19} strokeWidth={1.8} />,
        onSelect: () => setDesignState(kind === 'skirting' ? { skirting: null } : { cornice: null }),
      },
      ...trimProfilesOf(kind).map((def: TrimProfileDef) => ({
        key: `${kind}:${def.id}`,
        label: trimLabel(def),
        // The catalogue's own section drawing where there is one — the same
        // preview the surface ring shows. `detail={false}` asked for the flat
        // silhouette, which threw away the milled detail that tells one
        // profile from the next.
        fill: <TrimThumb def={def} />,
        // Switching profile adopts that profile's own catalogue sizes, the
        // same thing the panel's picker does.
        onSelect: () => setDesignState(
          kind === 'skirting'
            ? { skirting: { id: def.id, heightMm: def.defaultHeightMm, widthMm: def.defaultWidthMm } }
            : { cornice: { id: def.id, heightMm: def.defaultHeightMm, widthMm: def.defaultWidthMm } },
        ),
      })),
    ]

    // The tour's furniture step needs something to show: with an empty catalog (and no uploads) it is skipped.
    const hasFurniture = uploads.length > 0
      || Object.keys(RING_ROOM).some((k) => modelsForRoom(RING_ROOM[k]).length > 0)

    const categories: ArcCategory[] = [
      {
        // Mebel opens the rooms first, and a room opens its models: the whole
        // catalog in one arc was a long scroll when the user knows they want
        // a bed. Uploads keep a room of their own, since they have no room
        // type in the catalog and would otherwise have nowhere to appear.
        key: 'mebel',
        tourKey: hasFurniture ? 'mebel' : undefined,
        label: t('studio.shared.mebel'),
        icon: <Sofa size={19} strokeWidth={1.8} />,
        items: [
          ...ownRoomFirst([
            {
              key: 'room:mehmonxona', label: t('studio.add.room_mehmonxona'),
              icon: <Sofa size={19} strokeWidth={1.8} />,
              items: modelsForRoom('mehmonxona'),
              onSelect: () => {},
            },
            {
              key: 'room:oshxona', label: t('studio.add.room_oshxona'),
              icon: <ChefHat size={19} strokeWidth={1.8} />,
              items: modelsForRoom('oshxona'),
              onSelect: () => {},
            },
            {
              key: 'room:yotoqxona', label: t('studio.add.room_yotoqxona'),
              icon: <BedDouble size={19} strokeWidth={1.8} />,
              items: modelsForRoom('yotoqxona'),
              onSelect: () => {},
            },
            {
              key: 'room:vanna', label: t('studio.add.room_vanna'),
              icon: <Bath size={19} strokeWidth={1.8} />,
              items: modelsForRoom('hammom'),
              onSelect: () => {},
            },
          // A room with no models is left out: its button opened nothing (owner, 2026-12-01: a
          // bathroom's «Vanna» once its fixtures moved to Jihozlar). It comes back with a model.
          ].filter((room) => (room.items?.length ?? 0) > 0), roomKind),
          ...(uploads.length
            ? [{
                key: 'room:yuklangan', label: t('studio.arc.uploaded'),
                icon: <Upload size={19} strokeWidth={1.8} />,
                items: uploads,
                onSelect: () => {},
              }]
            : []),
        ],
        // Nothing uploaded yet: the panel is where you add one, so send them
        // there rather than showing an arc with nothing on it.
        emptyItem: { key: 'mebel:none', label: t('studio.radial.panel'), icon: <Plus size={19} strokeWidth={1.8} />, closesMenu: true, onSelect: () => openPanelAt('mebel') },
      },
      // Bathrooms and kitchens: the fixtures (Jihozlar) and "add a point", which is Quvurlar's
      // (spec 2026-11-08, split 2026-11-18).
      ...(visibleStages(roomKind).some((st) => st.key === 'jihozlar') ? [{
        key: 'jihozlar',
        label: t('studio.lib.stage.jihozlar'),
        icon: <Droplets size={19} strokeWidth={1.8} />,
        items: [
          ...plumbingForRoom(catalogFurniture, roomKind)
            .map((f) => ({
              key: `sx:${f.id}`,
              label: fixtureDisplayName(f.name_uz, t),
              icon: <Store size={19} strokeWidth={1.8} />,
              imageUrl: f.thumbnail_url ?? undefined,
              onSelect: () => placeFurniture({
                id: nanoid(),
                furniture_id: f.id,
                ...nextFurnitureSpot({
                  name: f.name_uz, category: f.category,
                  sizeM: { w: (f.footprint_w ?? 0) / 100, d: (f.footprint_d ?? 0) / 100 },
                  heightM: f.height_cm ? f.height_cm / 100 : undefined,
                }),
              }),
            })),
          // The pieces the catalog does not sell (user's complaint 2026-11-23): added here in two taps, where
          // they had gone through the panel. Each is put where the panel's button puts it, then dragged.
          ...(roomKind === 'oshxona' ? [
            { key: 'sx:sink', label: t('studio.santexnika.sink'), icon: <Droplets size={19} strokeWidth={1.8} />, onSelect: () => { if (!addKitchenSink()) notify?.(t('studio.santexnika.sink_no_room')) } },
            { key: 'sx:dish', label: t('studio.santexnika.dish'), icon: <Square size={19} strokeWidth={1.8} />, onSelect: () => { if (!addDishwasher()) notify?.(t('studio.santexnika.dish_no_room')) } },
          ] : []),
          ...(roomKind === 'hammom' ? [
            { key: 'sx:rail', label: t('studio.santexnika.rail'), icon: <Rows3 size={19} strokeWidth={1.8} />, onSelect: () => { if (!addTowelRail()) notify?.(t('studio.santexnika.rail_no_room')) } },
          ] : []),
          { key: 'sx:washer', label: t('studio.santexnika.washer'), icon: <WashingMachine size={19} strokeWidth={1.8} />, onSelect: () => { if (!addWasher()) notify?.(t('studio.santexnika.washer_no_room')) } },
          // One boiler a room: once on it is switched off in the panel, not here.
          ...(waterHeater === true ? [] : [
            { key: 'sx:heater', label: t('studio.santexnika.heater_short'), icon: <Heater size={19} strokeWidth={1.8} />, onSelect: () => setDesignState({ waterHeater: true }) },
          ]),
          // The Jihozlar panel (machines, towel rail, boiler, screens, warnings): on a phone the arc is
          // the only way to it, and only Quvurlar had a door after the split (QA 2026-11-18).
          { key: 'sx:panel', label: t('studio.radial.panel_jihozlar'), icon: <SlidersHorizontal size={19} strokeWidth={1.8} />, closesMenu: true, onSelect: () => openPanelAt('jihozlar') },
          { key: 'sx:add', label: t('studio.santexnika.add'), icon: <Plus size={19} strokeWidth={1.8} />, closesMenu: true, onSelect: () => openPanelAt('quvurlar') },
        ],
      }] : []),
      {
        key: 'rang',
        label: t('studio.radial.rang'),
        icon: <Wallpaper size={19} strokeWidth={1.8} />,
        // The paint panel last (mobile QA 2026-11-19, #350): the shop's wall paints are there, and a phone had no way to them.
        items: [...papers, { key: 'rang:panel', label: t('studio.radial.panel_boyoq'), icon: <SlidersHorizontal size={19} strokeWidth={1.8} />, closesMenu: true, onSelect: () => openPanelAt('boyoq') }],
        emptyItem: { key: 'rang:none', label: t('studio.radial.panel'), icon: <Plus size={19} strokeWidth={1.8} />, closesMenu: true, onSelect: () => openPanelAt('boyoq') },
      },
      {
        key: 'chiroq',
        label: t('studio.shared.chiroq'),
        icon: <Lightbulb size={19} strokeWidth={1.8} />,
        items: fixtures,
        emptyItem: { key: 'chiroq:none', label: t('studio.radial.panel'), icon: <Plus size={19} strokeWidth={1.8} />, closesMenu: true, onSelect: () => openPanelAt('chiroq') },
      },
      {
        key: 'pol',
        label: t('studio.shared.pol'),
        icon: <Grid3x3 size={19} strokeWidth={1.8} />,
        items: [
          {
            key: 'pol:parket',
            label: t('studio.shared.parket'),
            icon: <Grid3x3 size={19} strokeWidth={1.8} />,
            items: patterns,
            onSelect: () => {},
          },
          {
            key: 'pol:kafel',
            label: t('studio.shared.kafel'),
            icon: <Grid3x3 size={19} strokeWidth={1.8} />,
            // Size first, then the face: with tile, those are the two things
            // being chosen, and neither is a choice without the other.
            items: TILE_SIZES.map((size) => ({
              key: `kafel:${size.label}`,
              label: size.label,
              fill: <TileThumb lengthCm={size.lengthCm} widthCm={size.widthCm} color={FLOOR_COLORS.tile} />,
              onSelect: () => {},
              items: TILE_FACES.map((face) => ({
                key: `kafel:${size.label}:${face.url ?? 'plain'}`,
                label: t(face.labelKey),
                ...(face.url
                  ? { imageUrl: face.url }
                  : { fill: <TileThumb lengthCm={size.lengthCm} widthCm={size.widthCm} color={FLOOR_COLORS.tile} /> }),
                onSelect: () => setDesignState({
                  floorType: 'tile',
                  floorPattern: { id: TILE_PATTERN_ID as FloorPatternId, settings: tileSettings(size, face) },
                  floorConfigured: true,
                }),
              })),
            })),
            onSelect: () => {},
          },
          // The Pol panel: the heated floor and the full floor choices live there (QA 2026-11-18).
          { key: 'pol:panel', label: t('studio.radial.panel_pol'), icon: <SlidersHorizontal size={19} strokeWidth={1.8} />, closesMenu: true, onSelect: () => openPanelAt('pol') },
        ],
      },
      {
        // The Montaj panel (mobile QA 2026-11-19, #345): the list of the sockets and switches put on. A
        // phone had no way to it; they are put on from the wall's ring, so this is the panel only.
        key: 'montaj',
        label: t('studio.lib.stage.montaj'),
        icon: <Plug size={19} strokeWidth={1.8} />,
        items: [
          { key: 'montaj:panel', label: t('studio.radial.panel_montaj'), icon: <SlidersHorizontal size={19} strokeWidth={1.8} />, closesMenu: true, onSelect: () => openPanelAt('montaj') },
        ],
      },
      {
        key: 'plintus',
        label: t('studio.shared.plintus'),
        icon: <Ruler size={19} strokeWidth={1.8} />,
        items: trimItems('skirting'),
      },
      {
        key: 'karniz',
        label: t('studio.shared.karniz'),
        icon: <Frame size={19} strokeWidth={1.8} />,
        items: trimItems('cornice'),
      },
    ]
    // A room of known type keeps Furniture and Jihozlar only (spec 2026-12-01): the rest are on the rings
    // a surface tap opens (Rang and the paint panel on the wall, Montaj under the wall's Elektr, Pol and
    // Plintus on the floor, Chiroq and Karniz on the ceiling). A room of no known type keeps them all.
    return roomTypeKnown ? categories.filter((c) => c.key === 'mebel' || c.key === 'jihozlar') : categories
  }, [
    userFurniture, catalogFurniture, furniture, wallpapers, lights, geometry, roomKind, roomTypeKnown,
    placeFurniture, addLight, setWallCovering, selectedWall, openPanelAt,
    setDesignState, floorType, floorTexture, floorPattern, t,
    waterHeater, addTowelRail, addWasher, addDishwasher, addKitchenSink, notify,
  ])
}
