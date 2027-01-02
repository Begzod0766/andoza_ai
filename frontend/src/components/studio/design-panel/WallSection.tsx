import * as React from "react";
import { textureThumbProps } from "@/lib/sharedWallTexture";
import { isWallPaint } from "@/lib/wallPaint";
import { formatDecimal } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { getMaterials, previewEstimate } from "@/lib/api";
import type { Room, Material } from "@/lib/api";
import { useTranslation } from "react-i18next";
import { useShownFurniture } from "@/hooks/useShownFurniture";
import { useRoomStore, resolveWallColor } from "@/store/roomStore";
import type { WallCovering } from "@/store/roomStore";
import { computeOboyRolls } from "@/lib/oboySmeta";
import { useDebounce } from "@/hooks/useDebounce";
import { getWallTargets, FLOOR_TARGET, CEILING_TARGET, SKIRTING_TARGET, CORNICE_TARGET, resolveTargetWall, type WallTarget } from "./shared";
import { SkirtingGroup } from "./FloorControls";
import { CorniceGroup } from "./CeilingTargetPanel";
import { CeilingTargetPanel } from "./CeilingTargetPanel";
import { WallFloorTargetPanel } from "./WallFloorTargetPanel";
import { ExistingFinishCard } from "./ExistingFinishCard";
import { SurfacePicker } from "./WallTargetChips";
import { WallPanelGenerator } from "./WallPanelGenerator";
import { MaterialSwatch } from "../MaterialSwatch";

/** The Bo'yoq panel's two tabs. "texture" is labelled Oboy — an
 *  uploaded/library wallpaper image. */
import { WALL_COLORS, wallColorName } from "@/lib/wallPalette";
import { TileHeightControls } from "./TileHeightControls";
import { TileWorkPicks } from "./TileWorkPicks";
import { BacksplashControls } from "./BacksplashControls";
import { kitchenSetWall } from "@/lib/backsplash";
import { placedFurnitureBoxes } from "@/features/studio/nextFurnitureSpot";
import { effectiveRoomType } from "@/lib/roomType";
import type { Backsplash } from "@/store/types";
import { isTileCovering } from "@/lib/tileBand";
import { wallNumber } from "@/lib/wallLabel";
import { TILE_FACES, TILE_SIZES, wallTileCovering, wallTileUrl, type TileSize } from "@/lib/tileCatalog";
import { loadImageAspect, shopTextureUrl, shopTileSizeMm, shopWallTileCovering } from "@/lib/shopSurfaceTexture";
import { intlLocale } from "@/i18n";

/** "tile" (Kafel) only in a bathroom or kitchen (QA 2026-11-18 #6): the same tiles as the radial ring. */
type CoveringMode = "paint" | "texture" | "tile";


/** Perceived lightness (0–1) of a #rrggbb, for deciding whether a swatch
 *  needs a white gap inside its selection ring. */
function swatchLuma(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

interface WallSectionProps {
  room: Room;
  selectedWall?: string | null;
  onWallChange?: (id: string | null) => void;
  applyWallCovering: (covering: WallCovering) => void;
  handleSetPaintColor: (color: string) => void;
  handleSetFloorType: (type: string) => void;
  renderTexturePicker: (
    intent: 'wallpaper' | 'plaster',
    onPick: (url: string, widthCm?: number | null) => void,
    libraryLabel: string,
  ) => React.ReactNode;
  /** True when the picker would render nothing (no upload for a non-admin, no
   *  library image): the «Devor rasmi» heading goes with it. */
  texturePickerEmpty?: boolean;
  applyWallpaper: (url: string, widthCm?: number | null, rapportCm?: number | null) => void;
}

/**
 * "Bo'yoq" phase — wall/floor/ceiling target picker plus, depending on which
 * target is active: ceiling profile + settings, the full floor editor
 * (type, do'kon material, image), or wall paint/oboy/texture + the wall
 * panel generator.
 */
export function WallSection({
  room, selectedWall, onWallChange, applyWallCovering,
  handleSetPaintColor, handleSetFloorType, renderTexturePicker, texturePickerEmpty = false, applyWallpaper,
}: WallSectionProps) {
  const { t } = useTranslation()
  const textureUvwIdBase = React.useId();
  const designState = useRoomStore((s) => s.designState);
  const geometry = useRoomStore((s) => s.geometry);
  const ceilingHeight = useRoomStore((s) => s.ceilingHeight);
  // The wall the kitchen set stands against: a new backsplash goes there when no wall is picked (#335).
  const furniture = useShownFurniture();
  const catalogFurniture = useRoomStore((s) => s.catalogFurniture);
  const userFurniture = useRoomStore((s) => s.userFurniture);
  const setWall = React.useMemo(() => kitchenSetWall(geometry,
    placedFurnitureBoxes(useRoomStore.getState()).filter((p) => p.kitchenRow)
      .map((p) => ({ x: p.x / 1000, z: p.y / 1000, w: p.w, d: p.d, rotation: p.rotation }))),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [geometry, furniture, catalogFurniture, userFurniture]);
  const surfaces = useRoomStore((s) => s.surfaces);
  const applySurface = useRoomStore((s) => s.applySurface);
  const tweakWallCovering = useRoomStore((s) => s.tweakWallCovering);
  const roomType = useRoomStore((s) => s.roomType);
  const setDesignState = useRoomStore((s) => s.setDesignState);
  // A kitchen's backsplash block (spec 2026-11-14): by the room's type, else what its name reads as.
  const kind = effectiveRoomType(roomType, room.name ?? "");
  const isKitchen = kind === "oshxona";
  // A bathroom or kitchen is tiled: the Kafel tab, so a tile goes on every wall or one, not only
  // from the ring on the wall pressed (whose nearest wall is cut away).
  const wet = kind === "hammom" || isKitchen;
  function setBacksplashes(backsplashes: Backsplash[]) {
    setDesignState({ backsplashes });
  }

  /** A change to the covering the target already wears (tile height, texture mapping). Under ALL
   * the walls with a covering of their own keep it, here and in what is saved. */
  function tweakCovering(covering: WallCovering) {
    tweakWallCovering(targetWall, covering);
  }

  const [coveringMode, setCoveringMode] = React.useState<CoveringMode>("paint");

  const targetWall: WallTarget = resolveTargetWall(selectedWall);
  const setTargetWall = (w: WallTarget) => onWallChange?.(w === 'ALL' ? null : w);
  // ALL + one entry per actual wall in the room's own geometry, plus the
  // FLOOR/CEILING sentinels this section also targets — recomputed whenever
  // the room's walls change (a hand-drawn polygon room's walls aren't a
  // fixed A/B/C/D set, unlike a legacy rectangle room's).
  const wallTargets = React.useMemo(
    () => [...getWallTargets(geometry), FLOOR_TARGET, CEILING_TARGET, SKIRTING_TARGET, CORNICE_TARGET],
    [geometry.walls],
  );

  // Search-by-name over the do'kon strip below — debounced so typing
  // doesn't fire a request (and a React Query cache entry) per keystroke.
  const [boyoqQuery, setBoyoqQuery] = React.useState("");
  const debouncedBoyoqQuery = useDebounce(boyoqQuery, 300);

  // Real do'kon-managed paint products, same category ("boyoq") the smeta
  // engine prices wall paint against. Picking one (below) links the wall to
  // it via applySurface so the estimate prices it exactly instead of falling
  // back to an approximate per-litre guess.
  const { data: boyoqProducts = [] } = useQuery({
    queryKey: ["materials", "boyoq", debouncedBoyoqQuery],
    queryFn: () => getMaterials({ category: "boyoq", q: debouncedBoyoqQuery || undefined, per_page: 20 }),
    // An enamel is for metal and wood, not a wall (kitchen QA 2026-11-18 K9).
    select: (rows) => rows.filter((m) => isWallPaint(m.name_uz)),
    staleTime: 10 * 60 * 1000,
  });

  // The shops' wall tiles that bring their own face (a photo and a size), for the Kafel tab:
  // laid on the target at their real size. The covering keeps the product's id, so the estimate
  // prices those walls at its price (smeta.py _wall_tile_lines).
  const { data: shopWallTiles = [] } = useQuery({
    queryKey: ["materials", "plitka", "devor"],
    queryFn: () => getMaterials({ category: "plitka", surface: "devor", per_page: 20 }),
    select: (rows) => rows.filter((m) => shopTextureUrl(m) && shopTileSizeMm(m)),
    enabled: wet && coveringMode === "tile",
    staleTime: 10 * 60 * 1000,
  });
  const tileRequest = React.useRef(0);
  React.useEffect(() => () => { tileRequest.current++; }, [targetWall, coveringMode, room.id]);
  async function applyShopWallTile(m: Material) {
    const request = ++tileRequest.current;
    const url = shopTextureUrl(m);
    const aspect = url ? await loadImageAspect(url) : null;
    if (request !== tileRequest.current) return;
    const covering = shopWallTileCovering(m, aspect, targetCovering);
    if (covering) {
      setPickedSize(null);
      applyWallCovering(covering);
    }
  }

  // Sync local mode/pattern state when the selected wall changes
  React.useEffect(() => {
    const c =
      targetWall === "ALL"
        ? designState.wallCoverings.ALL
        : (designState.wallCoverings[targetWall] ?? designState.wallCoverings.ALL);
    setPickedSize(null);
    if (wet && isTileCovering(c)) {
      setCoveringMode("tile");
    } else if (c.kind === "paint" || c.kind === "plaster") {
      // Bare plaster is the pre-finish state — offer the paint tab, which is
      // the first thing a user does to it.
      setCoveringMode("paint");
    } else {
      // 'texture' (an uploaded image — the Oboy tab), and also the legacy
      // generated-pattern coverings: those rooms keep rendering, but the
      // pattern editor they were made with is gone, so the image tab is the
      // closest place to land.
      setCoveringMode("texture");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetWall]);

  /** A real, priced do'kon boyoq product — links `surfaces` so the smeta
   * prices this wall exactly instead of falling back to an approximate
   * per-litre guess. */
  function handleSetPaintProduct(material: Material) {
    applyWallCovering({ kind: "paint", color: material.color_hex ?? "#D9D9D9" });
    applySurface(targetWall, material.id);
  }


  function handleSetCoveringMode(mode: CoveringMode) {
    setCoveringMode(mode);
    if (mode === "paint") {
      const currentColor = resolveWallColor(
        designState.wallCoverings,
        targetWall === "ALL" ? undefined : targetWall,
      );
      applyWallCovering({ kind: "paint", color: currentColor });
    }
    // "texture": don't auto-apply; wait for the user to pick or upload one.
  }

  function updateTextureProp(patch: Partial<{ repeatX: number; repeatY: number; offsetX: number; offsetY: number; rotation: number }>) {
    const c = targetWall === 'ALL'
      ? designState.wallCoverings.ALL
      : (designState.wallCoverings[targetWall] ?? designState.wallCoverings.ALL)
    if (c.kind !== 'texture') return
    tweakCovering({ ...c, ...patch })
  }

  const targetCovering = targetWall === "ALL"
    ? designState.wallCoverings.ALL
    : (designState.wallCoverings[targetWall] ?? designState.wallCoverings.ALL);

  // The Kafel tab's size: the one the target is tiled in, else the first.
  const tiledSize = TILE_SIZES.find((z) => targetCovering.kind === "texture"
    && TILE_FACES.some((f) => wallTileUrl(z, f) === targetCovering.url));
  const [pickedSize, setPickedSize] = React.useState<TileSize | null>(null);
  // A seller may use one photo for different sizes. Match the SKU, not just the URL.
  const shopTileId = targetCovering.kind === "texture" && targetCovering.finish === "tile"
    ? targetCovering.shopMaterialId : undefined;
  const shopTile = shopTileId ? shopWallTiles.find((m) => m.id === shopTileId) : undefined;
  const shopSize = shopTile && shopTileSizeMm(shopTile);
  const shopPreset = shopSize && TILE_SIZES.find((z) =>
    z.widthCm * 10 === shopSize[0] && z.lengthCm * 10 === shopSize[1]);
  // An unlisted size should not make a 600 × 600 preset look selected.
  const activeSize = pickedSize ?? (shopTileId ? shopPreset : tiledSize ?? TILE_SIZES[0]);
  const tileSize = activeSize ?? TILE_SIZES[0];
  const wallColorForPreview = resolveWallColor(designState.wallCoverings);
  const hasOboy = Object.values(designState.wallCoverings).some((c) => c?.kind === "oboy");

  // Which real do'kon paint product (if any) the current target wall is
  // linked to — derived from `surfaces` rather than separate local state, so
  // it stays correct across wall switches and room reloads for free.
  const currentWallSurfaceId = surfaces[targetWall] ?? surfaces["ALL"];
  const activePaintProductId = boyoqProducts.some((p) => p.id === currentWallSurfaceId)
    ? currentWallSurfaceId
    : null;

  // Server smeta is authoritative; oboySmeta.ts is instant fallback only
  const { data: previewData, isLoading: previewLoading } = useQuery({
    queryKey: ["estimate-preview", room.id, designState],
    queryFn: () => previewEstimate(room.id),
    enabled: hasOboy && !!room.id,
    staleTime: 0,
    refetchInterval: false as const,
  });

  const smeta = hasOboy ? computeOboyRolls(geometry, designState.wallCoverings, ceilingHeight) : null;

  return (
    <>
      {/* Wall + floor selector */}
      <SurfacePicker options={wallTargets} value={targetWall} onSelect={setTargetWall} />

      {/* Ceiling design when "Shift" is selected */}
      {targetWall === 'CEILING' && <CeilingTargetPanel />}

      {/* Floor controls when "Pol" is selected */}
      {targetWall === 'FLOOR' && <WallFloorTargetPanel handleSetFloorType={handleSetFloorType} />}

      {/* The two trim runs, each with the same picker its own panel uses. */}
      {targetWall === 'SKIRTING' && <SkirtingGroup />}
      {targetWall === 'CORNICE' && <CorniceGroup />}

      {/* Bo'yoq / Oboy / Tekstura controls — only for actual walls. CEILING
       * has its own finish (the "Shift turi" section above, ceiling.settings.color) —
       * nothing here ever reads a 'CEILING' wallCoverings/wallPanels entry, so this
       * used to render fully-interactive paint/oboy/panel controls for the ceiling
       * that saved a value nothing displayed, while getPanelCount() below always
       * showed "0 dona" since no wall in geometry has id 'CEILING'. */}
      {targetWall !== 'FLOOR' && targetWall !== 'CEILING'
        && targetWall !== 'SKIRTING' && targetWall !== 'CORNICE' && (<>
      {/* «Hozirgi holat»: the wall's old finish, when known, and the way back to it. */}
      <ExistingFinishCard target={targetWall} className="pt-5 border-t border-line" />
      {/* A tiled wall: how high the tile goes, and the paint above it. Above the tabs, so it is
       * there whichever tab is open (tile laid from the ring leaves the tab where it was). */}
      {isTileCovering(targetCovering) && (
        <section className="pt-5 border-t border-line">
          <TileHeightControls covering={targetCovering} ceilingMm={ceilingHeight} onChange={tweakCovering} />
        </section>
      )}
      {isKitchen && (
        <section className="pt-5 border-t border-line">
          <BacksplashControls geometry={geometry} ceilingMm={ceilingHeight} targetWall={targetWall}
            value={designState.backsplashes} onChange={setBacksplashes} setWall={setWall} />
        </section>
      )}
      <section className="pt-5 border-t border-line">
        <div className="flex gap-1 p-0.5 bg-card-soft rounded-lg">
          {(wet ? ["paint", "texture", "tile"] as const : ["paint", "texture"] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => handleSetCoveringMode(mode)}
              aria-pressed={coveringMode === mode}
              className={`min-h-11 flex-1 py-1.5 text-sm rounded-md font-medium transition-colors ${
                coveringMode === mode
                  ? "bg-card text-ink shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {mode === "paint" ? t("studio.dp.paint") : mode === "tile" ? t("studio.radial.kafel") : t("studio.radial.oboy")}
            </button>
          ))}
        </div>
      </section>

      {/* Tile: a size, then a face, as on the ring. Laid on the target, a tiled wall keeping its height. */}
      {coveringMode === "tile" && (
        <section className="pt-5 border-t border-line">
          <div className="flex flex-wrap gap-1.5 mb-3">
            {TILE_SIZES.map((z) => (
              <button key={z.label} type="button" onClick={() => { tileRequest.current++; setPickedSize(z); }} aria-pressed={z === activeSize}
                className={`min-h-11 px-2.5 py-1 text-sm rounded-full border transition-colors ${
                  z === activeSize ? "border-brand bg-brand/10 text-ink" : "border-line text-ink-muted hover:text-ink"}`}>
                {z.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {TILE_FACES.map((face) => {
              const url = wallTileUrl(tileSize, face);
              const on = targetCovering.kind === "texture" && targetCovering.url === url;
              const label = t(face.labelKey);
              return (
                <button key={face.slug} type="button" aria-label={label} title={label} aria-pressed={on}
                  onClick={() => { tileRequest.current++; applyWallCovering(wallTileCovering(tileSize, face, targetCovering)); }}
                  className={`flex flex-col items-center gap-1 rounded-lg p-1 border-2 transition-colors ${on ? "border-brand" : "border-transparent hover:border-line"}`}>
                  <img {...textureThumbProps(url)} alt="" loading="lazy" draggable={false} className="w-full aspect-square rounded-md object-cover" />
                  <span className="text-[10px] leading-tight text-ink-muted text-center">{label}</span>
                </button>
              );
            })}
          </div>
          {shopWallTiles.length > 0 && (
            <div className="mt-4">
              <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide mb-2">{t("studio.dokondan_tanlang")}</h3>
              <div className="grid grid-cols-3 gap-2" role="listbox" aria-label={t("studio.radial.kafel")}>
                {shopWallTiles.map((m) => {
                  const url = shopTextureUrl(m)!;
                  const [a, b] = shopTileSizeMm(m)!;
                  const on = shopTileId ? shopTileId === m.id
                    : targetCovering.kind === "texture" && targetCovering.url === url;
                  return (
                    <button key={m.id} type="button" role="option" aria-selected={on} title={m.name_uz}
                      onClick={() => { void applyShopWallTile(m); }}
                      className={`flex flex-col gap-1 rounded-lg p-1 border-2 text-left transition-colors ${on ? "border-brand" : "border-transparent hover:border-line"}`}>
                      <img {...textureThumbProps(url)} alt="" loading="lazy" draggable={false} className="w-full aspect-square rounded-md object-cover" />
                      <span className="text-[10px] leading-tight text-ink line-clamp-2">{m.name_uz}</span>
                      <span className="text-[10px] leading-tight text-ink-muted">{a}×{b} · {t("common.price_per_unit", { price: m.price_uzs.toLocaleString(intlLocale()), unit: m.unit })}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="mt-4"><TileWorkPicks /></div>
        </section>
      )}

      {/* Paint colors */}
      {coveringMode === "paint" && (
        <section className="pt-5 border-t border-line">
          <h3 className="text-sm font-semibold text-ink mb-3">{t("studio.devor_rangi")}</h3>
          <div className="flex flex-wrap gap-2">
            {WALL_COLORS.map((color) => {
              const isSelected = wallColorForPreview === color;
              // A dark swatch and the brand-blue ring are too close in
              // luminance to tell apart (the old Terrakota entry measured
              // ~2.25:1); the palette now has several such colours, so the
              // white inner gap is decided by luminance rather than by
              // naming one swatch.
              const isDark = swatchLuma(color) < 0.45;
              return (
                <button
                  key={color}
                  onClick={() => handleSetPaintColor(color)}
                  title={wallColorName(color)}
                  aria-label={wallColorName(color)}
                  className="w-11 h-11 rounded-full border-2 transition-transform hover:scale-110 active:scale-95"
                  style={{
                    backgroundColor: color,
                    // Brand blue selection ring — was "#D85A30" (the Terrakota
                    // *palette entry* above, reused by mistake as if it were
                    // the brand accent).
                    borderColor: isSelected ? (isDark ? "#FFFFFF" : "#1E40AF") : "#D1D5DB",
                    boxShadow: isSelected
                      ? (isDark ? "0 0 0 4px #1E40AF" : "0 0 0 2px #1E40AF")
                      : undefined,
                  }}
                  aria-pressed={isSelected}
                />
              );
            })}
          </div>

          {(boyoqProducts.length > 0 || boyoqQuery) && (
            <div className="mt-4">
              <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide mb-2">{t("studio.dokondan_tanlang")}</h3>
              <input
                type="text"
                value={boyoqQuery}
                onChange={(e) => setBoyoqQuery(e.target.value)}
                placeholder={t("studio.shared.qidirish")}
                className="w-full px-3 py-2 mb-2 text-sm border border-line rounded-card focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30 transition-colors"
              />
              {boyoqProducts.length === 0 ? (
                <p className="text-xs text-ink-muted">{t("studio.shared.topilmadi")}</p>
              ) : (
                <>
                  <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }}>
                    {boyoqProducts.map((product: Material) => (
                      <MaterialSwatch
                        key={product.id}
                        material={product}
                        isActive={activePaintProductId === product.id}
                        onClick={() => handleSetPaintProduct(product)}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] text-ink-muted mt-1.5">
                    {t("studio.rang_dokon_izoh")}
                  </p>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {/* Texture upload */}
      {coveringMode === "texture" && (
        <section className="space-y-3 pt-5 border-t border-line">
          {!texturePickerEmpty && (<>
            <h3 className="text-sm font-semibold text-ink">{t("studio.dp.wall_image")}</h3>
            {renderTexturePicker('wallpaper', applyWallpaper, t('studio.dp.wallpaper_library'))}
          </>)}
          {(() => {
            const c = targetWall === "ALL"
              ? designState.wallCoverings.ALL
              : (designState.wallCoverings[targetWall] ?? designState.wallCoverings.ALL)
            if (c.kind !== 'texture') return null
            return (
              <div className="space-y-3">
                {/* Preview + remove */}
                <div className="flex items-center gap-3 p-2 bg-card-soft rounded-lg border border-line">
                  <img src={c.url} alt={t("studio.dp.texture")} className="w-14 h-14 object-cover rounded-md border border-line shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-ink truncate">{t("studio.dp.uploaded_image")}</p>
                    <button
                      onClick={() => applyWallCovering({ kind: 'paint', color: '#F5F0E8' })}
                      className="min-h-11 min-w-11 rounded-lg px-3 text-sm font-medium text-red-600 dark:text-red-300 bg-red-500/10 hover:bg-red-500/20 mt-1"
                    >
                      {t("common.ochirish")}
                    </button>
                  </div>
                </div>

                {/* UVW controls */}
                <div className="space-y-2.5 p-3 bg-card-soft rounded-xl border border-line">
                  <p className="text-[11px] font-semibold text-ink-muted uppercase tracking-wide">{t("studio.dp.tex_settings")}</p>

                  {/* Scale — value = tiles per meter; display as tile size in cm */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label htmlFor={`${textureUvwIdBase}-scale-x`} className="text-xs text-ink-muted font-medium">{t("studio.dp.scale_x")}</label>
                      <span className="text-xs text-ink-muted tabular-nums">{Math.round(100 / c.repeatX)} {t("studio.dp.unit_cm")}</span>
                    </div>
                    <input id={`${textureUvwIdBase}-scale-x`} type="range" min="0.1" max="5" step="0.05" value={c.repeatX}
                      onChange={(e) => updateTextureProp({ repeatX: parseFloat(e.target.value) })}
                      className="w-full accent-brand h-1.5" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label htmlFor={`${textureUvwIdBase}-scale-y`} className="text-xs text-ink-muted font-medium">{t("studio.vertikal_cho_zish")}</label>
                      <span className="text-xs text-ink-muted tabular-nums">{formatDecimal(c.repeatY, 2)}×</span>
                    </div>
                    <input id={`${textureUvwIdBase}-scale-y`} type="range" min="0.1" max="4" step="0.05" value={c.repeatY}
                      onChange={(e) => updateTextureProp({ repeatY: parseFloat(e.target.value) })}
                      className="w-full accent-brand h-1.5" />
                  </div>

                  {/* Rotation */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label htmlFor={`${textureUvwIdBase}-rotation`} className="text-xs text-ink-muted font-medium">{t("studio.dp.rotate")}</label>
                      <span className="text-xs text-ink-muted tabular-nums">{Math.round(c.rotation * 180 / Math.PI)}°</span>
                    </div>
                    <input id={`${textureUvwIdBase}-rotation`} type="range" min="0" max={Math.PI * 2} step={Math.PI / 36} value={c.rotation}
                      onChange={(e) => updateTextureProp({ rotation: parseFloat(e.target.value) })}
                      className="w-full accent-brand h-1.5" />
                  </div>

                  {/* Offset */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label htmlFor={`${textureUvwIdBase}-offset-x`} className="text-xs text-ink-muted font-medium">{t("studio.dp.offset_x")}</label>
                      <span className="text-xs text-ink-muted tabular-nums">{formatDecimal(c.offsetX, 2)}</span>
                    </div>
                    <input id={`${textureUvwIdBase}-offset-x`} type="range" min="0" max="1" step="0.01" value={c.offsetX}
                      onChange={(e) => updateTextureProp({ offsetX: parseFloat(e.target.value) })}
                      className="w-full accent-brand h-1.5" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label htmlFor={`${textureUvwIdBase}-offset-y`} className="text-xs text-ink-muted font-medium">{t("studio.dp.offset_y")}</label>
                      <span className="text-xs text-ink-muted tabular-nums">{formatDecimal(c.offsetY, 2)}</span>
                    </div>
                    <input id={`${textureUvwIdBase}-offset-y`} type="range" min="0" max="1" step="0.01" value={c.offsetY}
                      onChange={(e) => updateTextureProp({ offsetY: parseFloat(e.target.value) })}
                      className="w-full accent-brand h-1.5" />
                  </div>

                  <button
                    onClick={() => updateTextureProp({ repeatX: 0.5, repeatY: 1.0, offsetX: 0, offsetY: 0, rotation: 0 })}
                    className="w-full min-h-11 rounded-lg border border-line px-2 text-sm font-medium text-accent hover:bg-brand/5"
                  >
                    {t("studio.dp.reset_defaults")}
                  </button>
                </div>
              </div>
            )
          })()}
        </section>
      )}

      {/* Oboy smeta */}
      {hasOboy && (
        <section className="p-3 bg-warn/10 border border-warn/30 rounded-card">
          <h4 className="text-xs font-semibold text-warn mb-1">{t("studio.dp.wallpaper_needed")}</h4>
          {previewLoading ? (
            <p className="text-sm text-warn">{t("studio.dp.calculating")}</p>
          ) : previewData ? (
            (() => {
              const oboyLines = previewData.lines.filter((l) => l.category === "oboy");
              const totalRolls = oboyLines.reduce((s, l) => s + l.quantity, 0);
              return (
                <>
                  <p className="text-sm font-bold text-warn">{t("studio.dp.rolls", { count: totalRolls })}</p>
                  <div className="mt-2 space-y-0.5">
                    {oboyLines.map((l, i) => (
                      <p key={i} className="text-xs text-warn">{l.label}: {t("studio.dp.rolls", { count: l.quantity })}</p>
                    ))}
                  </div>
                </>
              );
            })()
          ) : smeta && smeta.totalRolls > 0 ? (
            <>
              <p className="text-sm font-bold text-warn">{t("studio.dp.rolls", { count: smeta.totalRolls })} (~{formatDecimal(smeta.totalAreaM2, 1)} m²)</p>
              <div className="mt-2 space-y-0.5">
                {smeta.perWall.map((w) => (
                  <p key={w.wallId} className="text-xs text-warn">{t("studio.shared.wall_n", { id: wallNumber(w.wallId) })}: {t("studio.dp.rolls", { count: w.rolls })} ({formatDecimal(w.areaM2, 1)} m²)</p>
                ))}
              </div>
            </>
          ) : null}
        </section>
      )}

      {/* Panel generator */}
      <WallPanelGenerator targetWall={targetWall} />
      </>)}
    </>
  );
}
