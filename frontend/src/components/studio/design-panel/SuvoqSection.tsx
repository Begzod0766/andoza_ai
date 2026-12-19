import type * as React from "react";
import { useTranslation } from "react-i18next";
import { useEffect, useMemo } from "react";
import { useRoomStore } from "@/store/roomStore";
import { useAuthStore } from "@/store/authStore";
import type { WallCovering } from "@/store/roomStore";
import { PLASTER_FINISHES, plasterTextureUrl, plasterRepeat } from "@/lib/plasterFinishes";
import type { PlasterFinish } from "@/lib/plasterFinishes";
import { getWallTargets, resolveTargetWall, targetLabel, type WallTarget } from "./shared";
import { PLASTER_LAYERS_MM } from "@/lib/plasterLayer";
import { ShopPickList } from "./ShopPickList";

/** The plaster layer (phone QA 2026-12 K11): what the estimate's plaster line is priced at.
 *  Tapping the chosen layer again takes the choice off. */
function PlasterLayerChips() {
  const { t } = useTranslation();
  const chosen = useRoomStore((s) => s.designState.plaster?.thicknessMm ?? null);
  const setDesignState = useRoomStore((s) => s.setDesignState);
  const title = t("studio.dp.suvoq_layer");
  return (
    <div>
      <span className="text-xs text-ink-muted font-medium block mb-1.5">{title}</span>
      <div role="radiogroup" aria-label={title} className="flex flex-wrap gap-2">
        {PLASTER_LAYERS_MM.map((mm) => {
          const active = chosen === mm;
          return (
            <button
              key={mm}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setDesignState({ plaster: active ? null : { thicknessMm: mm } })}
              className={`min-h-[40px] px-3 rounded-full border-2 text-xs font-semibold transition-colors ${
                active ? "border-brand bg-brand/10 text-ink" : "border-line text-ink-muted hover:border-brand/40"
              }`}
            >
              {t("studio.dp.suvoq_layer_mm", { mm })}
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-[11px] text-ink-muted leading-snug">{t("studio.dp.suvoq_layer_hint")}</p>
    </div>
  );
}

interface SuvoqSectionProps {
  selectedWall?: string | null;
  onWallChange?: (id: string | null) => void;
  applyWallCovering: (covering: WallCovering) => void;
  handleSetPaintColor: (color: string) => void;
  renderTexturePicker: (
    intent: 'wallpaper' | 'plaster',
    onPick: (url: string) => void,
    libraryLabel: string,
  ) => React.ReactNode;
  /** True when the picker would render nothing (no upload for a non-admin, no
   *  library image): its heading goes with it. */
  texturePickerEmpty?: boolean;
  plasterUploadCovering: (url: string) => WallCovering;
  /** Suvoq phase only: hide the wall-target chips, the generated beton
   * finishes and every mapping control — the panel is just "upload an image /
   * pick one from the library", and picking applies it to ALL walls with a
   * fixed 100 cm × 100 cm UVW map. Shpaklovka keeps the full UI. */
  simplified?: boolean;
  /** Simplified mode: apply this library texture to every wall (clears
   * per-wall overrides) with the fixed 100 cm mapping. */
  applySuvoqTexture?: (url: string) => void;
  /** Simplified mode: strip the texture from every wall. */
  removeSuvoqTexture?: () => void;
}

/**
 * "Suvoq" / "Shpaklovka" phase — bare concrete / plaster finishes.
 *
 * Applies through the normal wall-covering path, so the finish is part of
 * the room's design state and is what the 3D viewport paints. The finishes
 * are generated as SVG data URLs, which means the wall keeps its surface
 * after a reload without depending on an uploaded file still being fetchable.
 */
export function SuvoqSection({
  selectedWall, onWallChange, applyWallCovering, handleSetPaintColor,
  renderTexturePicker, texturePickerEmpty = false, plasterUploadCovering,
  simplified, applySuvoqTexture, removeSuvoqTexture,
}: SuvoqSectionProps) {
  const { t } = useTranslation();
  const isAdmin = useAuthStore((s) => s.user?.is_admin === true);
  const wallCoverings = useRoomStore((s) => s.designState.wallCoverings);
  const geometry = useRoomStore((s) => s.geometry);
  const ceilingHeight = useRoomStore((s) => s.ceilingHeight);

  // ALL + one entry per actual wall in the room's own geometry — recomputed
  // whenever the room's walls change, so a hand-drawn polygon room's real wall
  // ids show up here instead of a stale/nonexistent A/B/C/D set.
  //
  // FLOOR and CEILING are deliberately NOT offered. Everything this section
  // applies is a wall covering, and the 3D only ever reads `ALL` or a real
  // `geometry.walls[].id` (resolveWallCovering → RoomShell), so a finish
  // applied to either sentinel was written to a key nothing renders and
  // silently did nothing — the same dead-key trap WallSection guards at its
  // `targetWall !== 'FLOOR' && targetWall !== 'CEILING'` check.
  const wallTargets = useMemo(
    () => getWallTargets(geometry),
    [geometry.walls],
  );

  // `selectedWall` is shared with the 3D viewport and survives a phase change,
  // so arriving here with the floor or ceiling still selected (ThreeDPage's
  // surface radial menu sets both) would aim every pick at that same dead key.
  // Fall back to ALL whenever the selection is not one of the chips above.
  const rawTarget: WallTarget = resolveTargetWall(selectedWall);
  const isWallTarget = wallTargets.some((w) => w.key === rawTarget);
  const targetWall: WallTarget = isWallTarget ? rawTarget : 'ALL';
  const setTargetWall = (w: WallTarget) => onWallChange?.(w === 'ALL' ? null : w);

  // The parent derives the key it WRITES from the same shared `selectedWall`,
  // so coercing the value locally would only fix the chip highlight. Clear the
  // selection instead, which moves the parent's target to ALL as well.
  useEffect(() => {
    if (!isWallTarget) onWallChange?.(null);
  }, [isWallTarget, onWallChange]);

  // Suvoq phase: no wall targeting, no generated finishes, no mapping
  // controls — upload/pick an image and it lands on every wall at a fixed
  // 100 cm × 100 cm tile (the parent owns that application logic).
  if (simplified) {
    return (
      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-ink mb-1">{t("studio.dp.suvoq_title")}</h3>
          <p className="text-[11px] text-ink-muted leading-snug">
            {t(isAdmin ? "studio.dp.suvoq_text" : "studio.dp.suvoq_text_shop")}
          </p>
        </div>

        <PlasterLayerChips />
        <ShopPickList smetaKey="suvoq" title={t("studio.dp.shop_plaster")} />

        {!texturePickerEmpty && (
          <div className="space-y-3">
            {renderTexturePicker(
              'plaster',
              (url) => applySuvoqTexture?.(url),
              t('studio.dp.library'),
            )}
          </div>
        )}

        <button
          onClick={() => removeSuvoqTexture?.()}
          className="w-full py-1.5 rounded-lg border border-line text-[11px] font-semibold text-ink-muted hover:text-ink"
        >
          {t('studio.dp.remove_texture')}
        </button>
      </section>
    );
  }

  const currentCoveringUrl = (() => {
    const c = targetWall === 'ALL' ? wallCoverings.ALL : (wallCoverings[targetWall] ?? wallCoverings.ALL);
    return c.kind === 'texture' ? c.url : null;
  })();

  function applyPlaster(finish: PlasterFinish) {
    const wallW = (geometry.walls.find((w) => w.id === 'A')?.length ?? 4000) / 1000;
    // Millimetres in the store, metres here — see plasterUploadCovering in
    // DesignPanel for the same conversion and what its absence looked like
    // (repeatY in the thousands, so every finish rendered as flat grey).
    const wallH = ceilingHeight > 0 ? ceilingHeight / 1000 : 2.7;
    const { repeatX, repeatY } = plasterRepeat(finish, wallW, wallH);
    applyWallCovering({
      kind: 'texture',
      url: plasterTextureUrl(finish),
      color: '#ffffff',
      repeatX,
      repeatY,
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
    });
  }

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-ink mb-1">{t("studio.dp.putty_title")}</h3>
        <p className="text-[11px] text-ink-muted leading-snug">
          {t("studio.dp.putty_text")}
        </p>
      </div>

      {/* The shops' primer and putty (seller catalogue step 7): a pick prices the estimate's line. */}
      <ShopPickList smetaKey="grunt" title={t("studio.dp.shop_primer")} />
      <ShopPickList smetaKey="shpatlyovka" title={t("studio.dp.shop_putty")} />

      {/* Which wall the finish lands on */}
      <div>
        <span className="text-[10px] font-bold text-ink-muted uppercase tracking-widest block mb-1.5">
          {t("studio.dp.which_wall")}
        </span>
        <div className="flex flex-wrap gap-1" role="listbox" aria-label={t("studio.dp.which_wall")}>
          {wallTargets.map((w) => (
            <button
              key={w.key}
              onClick={() => setTargetWall(w.key)}
              role="option"
              aria-selected={targetWall === w.key}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold border-2 transition-colors ${
                targetWall === w.key
                  ? 'border-brand bg-brand text-white'
                  : 'border-line bg-card text-ink-muted hover:border-line'
              }`}
            >
              {targetLabel(w)}
            </button>
          ))}
        </div>
      </div>

      {/* The finishes */}
      <div>
        <span className="text-[10px] font-bold text-ink-muted uppercase tracking-widest block mb-1.5">
          {t("studio.dp.concrete_texture")}
        </span>
        <div className="grid grid-cols-4 gap-2" role="listbox" aria-label={t("studio.dp.concrete_texture")}>
          {PLASTER_FINISHES.map((f) => {
            const url = plasterTextureUrl(f);
            const active = currentCoveringUrl === url;
            return (
              <button
                key={f.id}
                onClick={() => applyPlaster(f)}
                title={t(f.hintKey)}
                role="option"
                aria-selected={active}
                className={`rounded-xl border-2 overflow-hidden text-left transition-all ${
                  active ? 'border-brand ring-2 ring-brand/25' : 'border-line hover:border-brand/50'
                }`}
              >
                <span
                  className="block h-12 w-full"
                  style={{ backgroundImage: `url("${url}")`, backgroundSize: '120px 120px' }}
                />
                <span className="block truncate px-1 py-1 text-[10px] leading-tight font-semibold text-ink bg-card">
                  {t(f.nameKey)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Own image (admins) and the library — the upload goes to the shared library so the URL keeps resolving */}
      {!texturePickerEmpty && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">{t("studio.dp.putty_image")}</h3>
          {renderTexturePicker(
            'plaster',
            (url) => applyWallCovering(plasterUploadCovering(url)),
            t('studio.dp.library'),
          )}
        </div>
      )}

      <button
        onClick={() => handleSetPaintColor('#D8D3C8')}
        className="w-full py-1.5 rounded-lg border border-line text-[11px] font-semibold text-ink-muted hover:text-ink"
      >
        {t('studio.dp.remove_texture')}
      </button>
    </section>
  );
}
