import { useRef, useState, type ReactNode, type ChangeEvent } from "react";
import { textureThumbProps } from "@/lib/sharedWallTexture";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listStudioWallpapers, uploadWallpaper } from "@/lib/api";
import type { FloorPatternSettings } from "@/lib/floorGeometry";
import { useRoomStore } from "@/store/roomStore";
import { useAuthStore } from "@/store/authStore";
import { ExistingFinishCard } from "./ExistingFinishCard";
import { useTranslation } from "react-i18next";
import { FLOOR_TYPES } from "./shared";
import { FloorPatternGroup, SkirtingGroup } from "./FloorControls";
import { ShopFloorPicker } from "./ShopFloorPicker";
import { SCREED_CM_DEFAULT, SCREED_CM_MAX, SCREED_CM_MIN } from "@/lib/demolition";
import { TileWorkPicks } from "./TileWorkPicks";
import { ShopPickList } from "./ShopPickList";

function FloorOptions({ title, active, children }: { title: string; active?: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <details className="group mt-2 rounded-xl border border-line px-3">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 py-2 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <span className="flex-1">{title}</span>
        {active && <span className="text-xs text-accent">{t("floorPanel.enabled")}</span>}
        <span aria-hidden className="text-lg text-ink-muted group-open:rotate-180">⌄</span>
      </summary>
      <div className="pb-3 [&_button]:min-h-11 [&_input[type=checkbox]]:size-5">{children}</div>
    </details>
  );
}

/** «Styajka kerak» (2026-12-06, part C): a floor screed of 3-10 cm, 5 by default, kept in
 *  designState.screed for the estimate (smeta._extra_work_lines); unticked it is null. */
function ScreedControl() {
  const { t } = useTranslation();
  const screed = useRoomStore((s) => s.designState.screed ?? null);
  const setDesignState = useRoomStore((s) => s.setDesignState);
  const cm = screed ? Math.min(SCREED_CM_MAX, Math.max(SCREED_CM_MIN, Math.round(screed.thicknessMm / 10))) : SCREED_CM_DEFAULT;
  const set = (next: number) =>
    setDesignState({ screed: { thicknessMm: Math.min(SCREED_CM_MAX, Math.max(SCREED_CM_MIN, Math.round(next))) * 10 } });
  return (
    <div className="mb-3 space-y-2">
      <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          checked={screed !== null}
          onChange={(e) => setDesignState({ screed: e.target.checked ? { thicknessMm: SCREED_CM_DEFAULT * 10 } : null })}
        />
        {t("floorPanel.screed")}
      </label>
      {screed && (
        <div className="pl-6">
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={SCREED_CM_MIN}
              max={SCREED_CM_MAX}
              step={1}
              value={cm}
              aria-label={t("studio.dp.screed_thickness")}
              onChange={(e) => set(Number(e.target.value))}
              // min-w-0: a range input keeps WebKit's own ~130px width otherwise, and on the
              // phone's old half-width panel it pushed the «5 sm» beside it out of sight (phone QA 12-06 c).
              className="min-w-0 flex-1 accent-brand"
            />
            <span className="min-w-12 shrink-0 whitespace-nowrap text-right text-xs font-semibold tabular-nums text-ink">{t("studio.dp.screed_cm", { cm })}</span>
          </div>
          <p className="mt-1 text-[11px] text-ink-muted leading-snug">{t("studio.dp.screed_hint")}</p>
          {/* The shops' screed mix (seller catalogue step 7): the estimate buys its bags. */}
          <div className="mt-2"><ShopPickList smetaKey="styajka" title={t("studio.dp.shop_screed")} /></div>
        </div>
      )}
    </div>
  );
}

/**
 * "Pol" phase — the floor-type picker, the laying pattern (Naqsh) and
 * skirting (Plintus) shared with the Bo'yoq panel's "Pol" target (see
 * FloorControls.tsx), plus the floor-image library and a custom upload.
 * Do'kon products of the chosen type (ShopFloorPicker) are offered here too;
 * the whole-floor UVW map is the extra that stays in WallSection's "Pol" target.
 */
export function FloorSection({ onSetFloorType, heatable = false }: {
  onSetFloorType(type: string): void;
  /** A bathroom or a kitchen: the electric heated floor switch is offered (2026-11-18). */
  heatable?: boolean;
}) {
  const { t } = useTranslation()
  const floorType = useRoomStore((s) => s.designState.floorType);
  const tile = floorType === "tile";
  const floorTexture = useRoomStore((s) => s.designState.floorTexture);
  // Until the user picks something the 3D view shows a neutral floor, not the
  // schema default ('parquet'), so no type is highlighted as if it were chosen.
  const floorConfigured = useRoomStore((s) => s.designState.floorConfigured);
  const floorPattern = useRoomStore((s) => s.designState.floorPattern);
  const screedOn = useRoomStore((s) => !!s.designState.screed);
  const heatedFloor = useRoomStore((s) => s.designState.heatedFloor);
  const oldFloorShown = useRoomStore((s) => !!s.designState.existingFinish?.floor);
  const setFloorTexture = useRoomStore((s) => s.setFloorTexture);
  const setDesignState = useRoomStore((s) => s.setDesignState);
  const queryClient = useQueryClient();

  /** The floor-image library: the same shared media table the walls use, in
   *  its own 'pol' bucket, so floor images never show up in a wall picker. */
  const polLibrary = useQuery({
    queryKey: ["wallpapers", "pol"],
    queryFn: () => listStudioWallpapers("pol"),
    staleTime: 60_000,
  });

  /** The image currently on the floor — the pattern's plank texture when a
   *  pattern is laid, otherwise the legacy whole-floor image. */
  const activeTextureUrl = floorPattern ? (floorPattern.settings?.textureUrl ?? null) : (floorTexture ?? null);

  /** Apply an image to whatever the floor currently is: the pattern's planks
   *  when a pattern is laid, else the legacy flat floor. */
  function applyTexture(url: string | null) {
    setDesignState({ floorConfigured: true });
    if (floorPattern) patchSettings({ textureUrl: url });
    else setFloorTexture(url);
  }

  function patchSettings(patch: Partial<FloorPatternSettings>) {
    if (!floorPattern) return;
    setDesignState({
      floorPattern: { id: floorPattern.id, settings: { ...floorPattern.settings, ...patch } },
    });
  }

  // Own-image upload is for admins only: the Studio offers the shops' priced
  // products (#588), and a user's own photo is a floor nobody sells.
  const isAdmin = useAuthStore((s) => s.user?.is_admin === true);
  const hasLibrary = (polLibrary.data?.length ?? 0) > 0;
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Custom floor image → shared media library (only the URL is kept, exactly
   * like a wall image). Mirrors WallFloorTargetPanel.handleFloorTextureUpload:
   * if the upload can't reach the server we still show it from a data URL, but
   * say plainly it won't survive a reload rather than pretend it was saved.
   */
  async function handleUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError(t("studio.shared.faqat_rasm"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const uploaded = await uploadWallpaper(file, { kind: "pol" });
      applyTexture(uploaded.url);
      queryClient.invalidateQueries({ queryKey: ["wallpapers", "pol"] });
    } catch (err) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const url = ev.target?.result as string;
        if (url) applyTexture(url);
      };
      reader.readAsDataURL(file);
      setError(t("studio.dp.not_saved", { reason: err instanceof Error && err.message ? `: ${err.message}` : "" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h3 className="text-sm font-semibold text-ink mb-3">{t("studio.pol_turi")}</h3>
      {/* «Hozirgi holat»: the room's old floor, when known, and the way back to it. */}
      <ExistingFinishCard target="floor" className="mb-3" />
      {/* Not while the room's old floor is what shows (an existingFinish floor, «Hozirgi holat»). */}
      {!floorConfigured && !floorTexture && !floorPattern && !oldFloorShown && (
        <p className="mb-2 text-[13px] leading-snug text-ink-muted">
          {t("studio.pol_tanlanmagan")}
        </p>
      )}
      {/* Two a row in the full-width sheet (2026-12-07): four full-width bars took half its height. */}
      <div className="grid grid-cols-2 gap-2">
        {FLOOR_TYPES.map((ft) => (
          <button
            key={ft.key}
            aria-pressed={!!floorConfigured && floorType === ft.key && !floorTexture}
            // Picking a preset clears any custom image so the type takes effect.
            onClick={() => { if (floorTexture) setFloorTexture(null); onSetFloorType(ft.key); }}
            className={`w-full text-center px-3 py-2.5 rounded-card text-sm border-2 transition-colors ${
              floorConfigured && floorType === ft.key && !floorTexture
                ? "border-brand bg-brand/10 text-accent font-semibold"
                : "border-line hover:border-brand/40 text-ink"
            }`}
          >
            {t(ft.labelKey)}
          </button>
        ))}
      </div>

      {floorConfigured && floorType !== "concrete" && (
        <FloorOptions key={floorType} title={t("studio.dokondan_tanlang")}>
          <ShopFloorPicker compact />
        </FloorOptions>
      )}
      {(floorConfigured || floorPattern) && (floorType !== "concrete" || floorPattern) && (
        <FloorOptions key={`pattern-${floorType}`} title={t(floorType === "tile" ? "floorPanel.tileLayout" : "studio.dp.pattern")}>
          <FloorPatternGroup compact />
        </FloorOptions>
      )}
      {floorConfigured && floorType === "tile" && !floorTexture && (
        <FloorOptions title={t("floorPanel.tileParts")}><TileWorkPicks /></FloorOptions>
      )}
      {(floorConfigured || floorTexture || floorPattern || oldFloorShown) && (
        <FloorOptions title={t("studio.shared.plintus")}><SkirtingGroup compact /></FloorOptions>
      )}
      <FloorOptions title={t(heatable ? "floorPanel.preparation" : "floorPanel.level")} active={screedOn || (heatable && heatedFloor === true)}>
        {heatable && (
          <label className="min-h-11 flex items-center gap-2 text-sm text-ink">
            {/* Off unless ticked: the estimate reads only an exact true (smeta.py _heated_floor_lines). */}
            <input type="checkbox" checked={heatedFloor === true} onChange={(e) => setDesignState({ heatedFloor: e.target.checked })} />
            {t("studio.heated_floor")}
          </label>
        )}
        <ScreedControl />
      </FloorOptions>

      {/* Floor image: the plank texture when a pattern is laid, otherwise the
          whole-floor image. Same 'pol' library either way. */}
      {/* Hidden whole when it would hold nothing: no upload, no library image, none on the floor. */}
      {(isAdmin || (floorConfigured && hasLibrary) || activeTextureUrl) && (
      <FloorOptions title={t("floorPanel.appearance")}>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-ink">
          {floorPattern ? t(tile ? "floorPanel.tileTexture" : "studio.dp.board_texture") : t("studio.dp.floor_image")}
        </h3>
        <p className="text-[11px] text-ink-muted leading-snug">
          {floorPattern
            ? t(tile ? "floorPanel.tileHint" : "studio.dp.board_hint")
            : t("studio.dp.floor_hint")}
        </p>
        {hasLibrary && polLibrary.data && (
          <div className="grid grid-cols-4 gap-1.5">
            {polLibrary.data.map((w) => {
              const on = activeTextureUrl === w.url;
              return (
                <button
                  key={w.id}
                  onClick={() => applyTexture(w.url)}
                  title={w.name}
                  className={`rounded-lg overflow-hidden border-2 transition-colors ${
                    on ? "border-brand" : "border-line hover:border-brand/40"
                  }`}
                >
                  <img {...textureThumbProps(w.url)} alt={w.name} className="w-full aspect-square object-cover" />
                </button>
              );
            })}
          </div>
        )}
        {activeTextureUrl && floorPattern && (
          <div>
            <span className="text-xs text-ink-muted block mb-1">{t("studio.dp.texture_rotation")}</span>
            <div className="flex gap-1.5">
              {([0, 90] as const).map((deg) => {
                const on = (floorPattern.settings?.textureRotation ?? 0) === deg;
                return (
                  <button
                    key={deg}
                    onClick={() => patchSettings({ textureRotation: deg })}
                    className={`flex-1 py-1.5 text-xs rounded-md border transition-colors ${
                      on ? "border-brand bg-brand/10 text-accent font-semibold"
                        : "border-line text-ink-muted hover:border-brand/40"
                    }`}
                  >
                    {deg}°
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {activeTextureUrl && (
          <button
            onClick={() => applyTexture(null)}
            className="w-full py-1.5 text-xs font-medium text-red-500 hover:text-red-600 border border-line hover:border-red-300 rounded-card transition-colors"
          >
            {t("studio.dp.remove_texture")}
          </button>
        )}
        {isAdmin && (<>
        <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide pt-1">{t("studio.oz_rasmingiz")}</h3>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleUpload} />
        <button
          onClick={() => { setError(null); fileRef.current?.click(); }}
          disabled={busy}
          className="w-full flex flex-col items-center justify-center gap-2 py-6 border-2 border-dashed border-line rounded-xl text-ink-muted hover:border-brand/50 hover:text-accent transition-colors disabled:opacity-50"
        >
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <path d="M21 15l-5-5L5 21" />
          </svg>
          <span className="text-sm font-medium">{busy ? t("studio.shared.yuklanmoqda") : t("studio.shared.rasm_yuklash")}</span>
          <span className="text-xs text-ink-muted">{t("studio.shared.rasm_format")}</span>
        </button>
        {error && <p className="text-xs text-warn leading-snug">{error}</p>}
        </>)}
        {activeTextureUrl && (
          <div className="flex items-center gap-2">
            <img src={activeTextureUrl} alt={t("studio.dp.floor_image")} className="w-10 h-10 rounded-lg object-cover border border-line" />
            <span className="flex-1 text-xs text-ink-muted">
              {floorPattern ? t(tile ? "floorPanel.tileApplied" : "studio.dp.applied_boards") : t("studio.dp.applied_image")}
            </span>
            <button
              onClick={() => applyTexture(null)}
              className="text-xs text-red-500 hover:text-red-600 font-medium"
            >
              {t("common.ochirish")}
            </button>
          </div>
        )}
      </div>
      </FloorOptions>
      )}
    </section>
  );
}

