import * as React from "react";
import { useTranslation } from "react-i18next";
import { useRoomStore } from "@/store/roomStore";
import type { DesignState } from "@/store/roomStore";
import {
  CEILING_DESIGNS, CEILING_SETTING_RANGE, DEFAULT_CEILING_DESIGN, STRETCH_FINISHES,
  ceilingDesign, resolveCeilingSettings,
  type CeilingDesignId, type CeilingSettings, type CeilingSettingKey,
} from "@/lib/ceilingDesigns";
import {
  trimProfilesOf, trimProfileSvgPath, resolveTrim, trimFromProduct,
  TRIM_HEIGHT_RANGE_MM, TRIM_WIDTH_RANGE_MM, trimLabel, type TrimProfileDef,
} from "@/lib/trimProfiles";
import { LightSymbol } from "@/lib/catalogIcons";
import { lightType } from "@/lib/lightCatalog";
import { CeilingPreview } from "@/lib/ceilingPreview";
import { ShopPickList, pickedSurfaceKey } from "./ShopPickList";
import type { Material } from "@/lib/api/materials";

/**
 * Ceiling profile + settings — shown from WallSection when the "Shift"
 * target is selected. Self-contained apart from `syncToApi`, which stays a
 * single shared instance owned by DesignPanel (see WallSection's own props
 * doc for why).
 */
// Human names for the swatches below, in the same convention as WallSection's
// WALL_COLOR_NAMES — without these, screen readers and colorblind users have
// no way to tell the buttons apart (a raw hex string reads out as noise).
const CEILING_COLOR_NAMES = {
  "#FFFFFF": "studio.dp.cc_white",
  "#F4F1EA": "studio.dp.cc_ivory",
  "#EDE9E0": "studio.dp.cc_sand",
  "#E3E6E8": "studio.dp.cc_silver",
  "#D8D3C8": "studio.dp.cc_ash",
} as const;

export function CeilingTargetPanel({ syncToApi }: {
  syncToApi: (ds: DesignState) => void;
}) {
  const { t } = useTranslation();
  const settingsIdBase = React.useId();
  const designState = useRoomStore((s) => s.designState);
  const setDesignState = useRoomStore((s) => s.setDesignState);
  const filmPick = useRoomStore((s) => s.surfaces[pickedSurfaceKey("natyajnoy")]);
  const applySurface = useRoomStore((s) => s.applySurface);

  const ceilingCfg = designState.ceiling ?? { design: DEFAULT_CEILING_DESIGN };
  const activeCeiling = ceilingDesign(ceilingCfg.design);
  const ceilingSettings = resolveCeilingSettings(activeCeiling, ceilingCfg.settings);

  function handleSetCeilingDesign(id: CeilingDesignId) {
    // Settings are kept across a switch: a border width chosen for one profile
    // is still the border width the room wants under the next one.
    const next = { design: id, settings: ceilingCfg.settings };
    setDesignState({ ceiling: next });
    syncToApi({ ...designState, ceiling: next });
  }

  function writeSettings(patch: Partial<CeilingSettings>) {
    const next = { ...ceilingCfg, settings: { ...ceilingCfg.settings, ...patch } };
    setDesignState({ ceiling: next });
    syncToApi({ ...designState, ceiling: next });
  }

  function handleCeilingSetting(patch: Partial<CeilingSettings>) {
    // A shop film is priced as the film it is (seller ceiling materials, 2026-12-14): a finish or
    // colour picked by hand is no longer that film, so its pick goes.
    if (filmPick && ("finish" in patch || "color" in patch)) applySurface(pickedSurfaceKey("natyajnoy"), "");
    writeSettings(patch);
  }

  /** A shop's film puts its own finish and colour on the ceiling; clearing it leaves them. */
  function handleFilmPick(film: Material | null) {
    if (!film) return;
    const patch: Partial<CeilingSettings> = {};
    if (film.finish === "glossy" || film.finish === "matte") patch.finish = film.finish;
    if (film.color_hex) patch.color = film.color_hex;
    writeSettings(patch);
  }

  const PRESET_COLORS = ["#FFFFFF", "#F4F1EA", "#EDE9E0", "#E3E6E8", "#D8D3C8"];
  const swatches = ceilingSettings.color && !PRESET_COLORS.includes(ceilingSettings.color.toUpperCase())
    ? [...PRESET_COLORS, ceilingSettings.color] : PRESET_COLORS;

  return (
    <>
      <section>
        <h3 className="text-sm font-semibold text-ink mb-1">{t("studio.radial.shift_turi")}</h3>
        <p className="text-xs text-ink-muted mb-3">
          {t("studio.dp.ceiling_hint")}
        </p>
        <div className="space-y-2">
          {CEILING_DESIGNS.map((cd) => {
            const active = ceilingCfg.design === cd.id;
            return (
              <button
                key={cd.id}
                onClick={() => handleSetCeilingDesign(cd.id)}
                className={`w-full text-left px-3 py-2.5 rounded-card border-2 transition-colors ${
                  active ? "border-brand bg-brand/10" : "border-line hover:border-brand/40"
                }`}
              >
                <span className="flex items-start gap-2.5">
                  <CeilingPreview
                    designId={cd.id}
                    className="w-12 h-8 flex-shrink-0 mt-0.5"
                  />
                  <span className="min-w-0">
                    <span className={`block text-sm ${active ? "text-accent font-semibold" : "text-ink"}`}>
                      {t(cd.labelKey)}
                    </span>
                    <span className="block text-xs text-ink-muted mt-0.5 leading-snug">{t(cd.hintKey)}</span>
                    {/* The fixtures that belong with this profile — the pairing
                        is half of what makes each one look like itself. */}
                    <span className="flex flex-wrap gap-1 mt-1.5">
                      {cd.lighting.map((id) => (
                        <span
                          key={id}
                          className="text-[10px] px-1.5 py-0.5 rounded-full bg-card-soft text-ink-muted border border-line"
                        >
                          <LightSymbol type={id} size={11} className="mr-1 inline -mt-0.5" />{t(lightType(id).nameKey)}
                        </span>
                      ))}
                    </span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Only the settings this profile responds to. The rest are inert
          for it, and a slider that does nothing is worse than no slider. */}
      {activeCeiling.uses.some((k) => k !== 'color') && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">{t("studio.dp.settings")}</h3>

          {/* A stretch ceiling's film (part D, 2026-12-06): the estimate prices them apart. */}
          {activeCeiling.uses.includes('finish') && (
            <div>
              <span className="text-xs text-ink-muted font-medium block mb-1.5">{t("studio.dp.stretch_finish")}</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("studio.dp.stretch_finish")}>
                {STRETCH_FINISHES.map((f) => {
                  const active = ceilingSettings.finish === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => handleCeilingSetting({ finish: f })}
                      className={`py-2 rounded-card border-2 text-sm transition-colors ${
                        active ? "border-brand bg-brand/10 text-accent font-semibold" : "border-line text-ink hover:border-brand/40"
                      }`}
                    >
                      {t(f === "glossy" ? "studio.dp.stretch_glossy" : "studio.dp.stretch_matte")}
                    </button>
                  );
                })}
              </div>
              <div className="mt-3">
                <ShopPickList smetaKey="natyajnoy" title={t("studio.dp.shop_film")} onPick={handleFilmPick} />
              </div>
            </div>
          )}

          {activeCeiling.uses.includes('strip') && (
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-xs text-ink-muted font-medium">{t("studio.dp.hidden_led")}</span>
              <input
                type="checkbox"
                checked={ceilingSettings.strip}
                onChange={(e) => handleCeilingSetting({ strip: e.target.checked })}
                className="accent-brand w-4 h-4"
              />
            </label>
          )}

          {(Object.keys(CEILING_SETTING_RANGE) as (keyof typeof CEILING_SETTING_RANGE)[])
            .filter((key) => activeCeiling.uses.includes(key as CeilingSettingKey))
            .filter((key) => key !== 'stripK' || ceilingSettings.strip)
            .map((key) => {
              const range = CEILING_SETTING_RANGE[key];
              const inputId = `${settingsIdBase}-${key}`;
              return (
                <div key={key}>
                  <div className="flex justify-between items-center mb-1">
                    <label htmlFor={inputId} className="text-xs text-ink-muted font-medium">{t(range.labelKey)}</label>
                    <span className="text-xs text-ink-muted tabular-nums">
                      {ceilingSettings[key]} {range.unit === 'mm' ? t('studio.dp.unit_mm') : range.unit}
                    </span>
                  </div>
                  <input
                    id={inputId}
                    type="range"
                    min={range.min}
                    max={range.max}
                    step={range.step}
                    value={ceilingSettings[key]}
                    onChange={(e) => handleCeilingSetting({ [key]: Number(e.target.value) })}
                    className="w-full accent-brand cursor-pointer"
                  />
                </div>
              );
            })}

          <div>
            <span className="text-xs text-ink-muted font-medium block mb-1.5">{t("studio.dp.ceiling_color")}</span>
            <div className="flex flex-wrap gap-1.5" role="listbox" aria-label={t("studio.dp.ceiling_color")}>
              {swatches.map((c) => {
                const active = ceilingSettings.color === c;
                const colorKey = CEILING_COLOR_NAMES[c as keyof typeof CEILING_COLOR_NAMES];
                const name = colorKey ? t(colorKey) : c;
                return (
                  <button
                    key={c}
                    onClick={() => handleCeilingSetting({ color: c })}
                    style={{ background: c }}
                    title={name}
                    aria-label={name}
                    aria-selected={active}
                    role="option"
                    className={`w-11 h-11 rounded-full border-2 transition-colors ${
                      active ? "border-brand" : "border-line"
                    }`}
                  />
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* The build itself, from a shop: only a dropped ceiling has one. The strip is
          priced whenever its setting is on, the same rule the estimate follows. */}
      {activeCeiling.id !== 'non_drop' && activeCeiling.id !== 'stretch' && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">{t("studio.dokondan_tanlang")}</h3>
          <ShopPickList smetaKey="gipsokarton" title={t("studio.dp.shop_board")} />
          <ShopPickList smetaKey="profil" title={t("studio.dp.shop_profile")} />
          {ceilingSettings.strip && <ShopPickList smetaKey="led_lenta" title={t("studio.dp.shop_strip")} />}
          <p className="text-[11px] text-ink-muted">{t("studio.dp.shop_pick_note")}</p>
        </section>
      )}

      <CorniceGroup syncToApi={syncToApi} />
    </>
  );
}


/**
 * "Galtel" — the ceiling cornice: which moulding runs round the wall/ceiling
 * junction, and the two numbers it takes. Unlike the skirting this is opt-in,
 * so an absent choice means no cornice and the thumbnails double as the add
 * control.
 */
export function CorniceGroup({ syncToApi }: { syncToApi: (ds: DesignState) => void }) {
  const { t } = useTranslation();
  const designState = useRoomStore((s) => s.designState);
  const setDesignState = useRoomStore((s) => s.setDesignState);

  const profiles = trimProfilesOf("cornice");
  const on = !!designState.cornice;
  const active = resolveTrim(designState.cornice, "cornice");
  const hRange = TRIM_HEIGHT_RANGE_MM.cornice;
  const wRange = TRIM_WIDTH_RANGE_MM.cornice;

  function apply(cornice: DesignState["cornice"]) {
    setDesignState({ cornice });
    syncToApi({ ...designState, cornice });
  }

  // The colour of the shop cornice picked for it (2026-12-14): kept through a profile or size change.
  const color = active.color ? { color: active.color } : {};

  /** Switching profile adopts that profile's own catalogue sizes. */
  function pick(def: TrimProfileDef) {
    apply({ id: def.id, heightMm: def.defaultHeightMm, widthMm: def.defaultWidthMm, ...color });
  }

  function patch(p: { heightMm?: number; widthMm?: number }) {
    apply({
      id: active.def.id,
      heightMm: Math.round(active.heightM * 1000),
      widthMm: Math.round(active.widthM * 1000),
      ...color,
      ...p,
    });
  }

  return (
    <section>
      <h3 className="text-sm font-semibold text-ink mb-1">{t("studio.dp.cornice")}</h3>
      <p className="text-xs text-ink-muted mb-3">
        {t("studio.dp.cornice_hint")}
      </p>
      <div className="grid grid-cols-4 gap-2">
        {profiles.map((def) => {
          const sel = on && active.def.id === def.id;
          return (
            <button
              key={def.id}
              onClick={() => pick(def)}
              title={trimLabel(def)}
              className={`rounded-card border-2 p-1 pb-1.5 text-left transition-colors ${
                sel ? "border-brand bg-brand/10" : "border-line hover:border-brand/40"
              }`}
            >
              <CorniceThumb def={def} />
              <span className={`block mt-1 text-[10px] leading-tight ${sel ? "text-accent font-semibold" : "text-ink-muted"}`}>
                {trimLabel(def)}
              </span>
            </button>
          );
        })}
      </div>

      {on ? (
        <>
          <div className="mt-3 space-y-2.5">
            <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide">{t("studio.dp.settings")}</h3>
            <TrimSlider
              label={t("studio.dp.height")} min={hRange.min} max={hRange.max} step={5}
              value={Math.round(active.heightM * 1000)}
              onChange={(v) => patch({ heightMm: v })}
            />
            <TrimSlider
              label={t("studio.dp.width")} min={wRange.min} max={wRange.max} step={5}
              value={Math.round(active.widthM * 1000)}
              onChange={(v) => patch({ widthMm: v })}
            />
          </div>
          <div className="mt-3">
            <ShopPickList
              smetaKey="galtel" title={t("studio.dokondan_tanlang")}
              // A cornice is sold by length: the pick gives the 3D moulding its colour only.
              onPick={(product) => apply(trimFromProduct({
                id: active.def.id, heightMm: Math.round(active.heightM * 1000), widthMm: Math.round(active.widthM * 1000),
              }, "cornice", product && { color_hex: product.color_hex }))}
            />
          </div>
          <button
            onClick={() => apply(null)}
            className="mt-2 w-full py-2 text-xs font-medium text-red-500 hover:text-red-600 border border-line hover:border-red-300 rounded-card transition-colors"
          >
            {t("studio.dp.cornice_remove")}
          </button>
        </>
      ) : (
        <button
          onClick={() => pick(profiles[0])}
          className="mt-2 w-full py-2 text-xs font-medium text-accent border border-line hover:border-brand/50 rounded-card transition-colors"
        >
          {t("studio.dp.cornice_add")}
        </button>
      )}
    </section>
  );
}

/** The cornice's real cross-section: ceiling along the top, wall down the left. */
function CorniceThumb({ def }: { def: TrimProfileDef }) {
  const d = React.useMemo(() => trimProfileSvgPath(def, true), [def]);
  // The millwork sheet's own section drawing, dimensions and all — the detail
  // a filled outline cannot carry. The outline below is still the fallback,
  // and is generated from the same `path` the moulding is built from.
  if (def.previewUrl) {
    return (
      <img
        src={def.previewUrl}
        alt=""
        loading="lazy"
        className="w-full aspect-square rounded-md bg-card object-contain p-0.5"
      />
    );
  }
  return (
    <svg viewBox="-6 -6 112 112" className="w-full aspect-square rounded-md bg-card-soft" aria-hidden>
      <path d="M-6,0 L106,0" stroke="#CBD5E1" strokeWidth="3" fill="none" />
      <path d="M0,-6 L0,106" stroke="#CBD5E1" strokeWidth="3" fill="none" />
      <path d={d} fill="#E8E4DA" stroke="#8A7F6D" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}

function TrimSlider({ label, value, min, max, step, onChange }: {
  label: string; value: number; min: number; max: number; step: number;
  onChange(v: number): void;
}) {
  const { t } = useTranslation();
  return (
    <label className="block">
      <span className="flex justify-between text-xs text-ink-muted mb-0.5">
        <span>{label}</span>
        <span className="tabular-nums text-ink">{value} {t("studio.dp.unit_mm")}</span>
      </span>
      <input
        type="range"
        min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-brand"
      />
    </label>
  );
}
