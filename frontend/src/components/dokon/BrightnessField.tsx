import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BRIGHTNESS_MAX,
  BRIGHTNESS_MIN,
  BRIGHTNESS_STEP,
  brightnessLabel,
  isNeutralBrightness,
  toneTableValues,
} from "@/lib/wallpaperTone";

/**
 * The shop's brightness slider on an oboy form, with a live preview (spec
 * 2026-12-19-wallpaper-brightness). A phone often photographs a white paper grey and the Studio
 * draws the photo as it is, so the shop brightens (or darkens) it here; the server applies the same
 * curve to the stored picture (backend app/services/wallpaper_tone.py) and keeps the original.
 *
 * The preview is an SVG feComponentTransfer table of the same curve: no pixels are read, so a
 * picture from another origin works too.
 */
export function BrightnessField({
  value,
  onChange,
  file,
  baseUrl,
}: {
  value: number;
  onChange: (value: number) => void;
  /** A new photo picked in the form: previewed from the device. */
  file?: File | null;
  /** Otherwise the stored picture without the brightness step (brightness_base_url ?? url). */
  baseUrl?: string | null;
}) {
  const { t } = useTranslation();
  const filterId = `wp-tone-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  useEffect(() => {
    // (no object URLs outside a browser, e.g. under jsdom: the preview is just left out)
    if (!file || typeof URL.createObjectURL !== "function") { setFileUrl(null); return; }
    const url = URL.createObjectURL(file);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const src = fileUrl ?? baseUrl ?? null;
  const table = useMemo(() => toneTableValues(value), [value]);
  const neutral = isNeutralBrightness(value);
  const label = brightnessLabel(value);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={`${filterId}-range`} className="text-sm font-medium text-ink">
          {t("seller.wallpapers.brightness")}
          {label && <span className="ml-2 text-xs font-semibold text-accent tabular-nums">{label}</span>}
        </label>
        <button
          type="button"
          onClick={() => onChange(1)}
          disabled={neutral}
          className="min-h-[36px] px-3 rounded-xl border border-line text-xs font-semibold text-ink disabled:opacity-40"
        >
          {t("seller.wallpapers.brightness_reset")}
        </button>
      </div>
      {src && (
        <div className="relative overflow-hidden rounded-xl border border-line bg-white">
          <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
            <filter id={filterId} colorInterpolationFilters="sRGB">
              <feComponentTransfer>
                <feFuncR type="table" tableValues={table} />
                <feFuncG type="table" tableValues={table} />
                <feFuncB type="table" tableValues={table} />
              </feComponentTransfer>
            </filter>
          </svg>
          <img
            src={src}
            alt={t("seller.wallpapers.brightness_preview")}
            className="block w-full h-40 object-cover"
            style={neutral ? undefined : { filter: `url(#${filterId})` }}
          />
        </div>
      )}
      <input
        id={`${filterId}-range`}
        type="range"
        min={BRIGHTNESS_MIN}
        max={BRIGHTNESS_MAX}
        step={BRIGHTNESS_STEP}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-brand min-h-[44px]"
      />
      <p className="text-xs text-ink-muted">{t("seller.wallpapers.brightness_hint")}</p>
    </div>
  );
}
