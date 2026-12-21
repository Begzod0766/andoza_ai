import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PriceInput } from "@/components/ui/PriceInput";
import { suggestWallpaperBrightness, updateMyWallpaper, uploadMyWallpaper, type Wallpaper } from "@/lib/api";
import { FlattenPhotoField } from "@/components/dokon/FlattenPhotoField";
import { BrightnessField } from "@/components/dokon/BrightnessField";
import { isRemovedByShop } from "./removedByShop";
import { type FormError, formErrorText, requestError } from "@/lib/formError";
import { STANDARD_ROLL_WIDTHS_CM, isStandardRollWidth } from "@/lib/wallpaperWidth";

export const WALLPAPERS_KEY = ["seller", "wallpapers"] as const;

/** Add an oboy to the shop, or edit one. The image can only be replaced while
 *  the wallpaper is still pending or rejected; the server refuses it after. */
export function SellerWallpaperFormDialog({
  open,
  onOpenChange,
  wallpaper,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The wallpaper being edited; absent when adding a new one. */
  wallpaper?: Wallpaper | null;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const editing = !!wallpaper;
  const canReplaceImage = !wallpaper || wallpaper.status !== "approved" && !isRemovedByShop(wallpaper);
  const [name, setName] = useState(wallpaper?.name ?? "");
  const [price, setPrice] = useState(wallpaper?.price_uzs != null ? String(wallpaper.price_uzs) : "");
  // 53 / 106 / other: the width is the seller's own choice, never a value filled in for them.
  const [width, setWidth] = useState(wallpaper?.width_cm != null ? String(wallpaper.width_cm) : "");
  const [otherWidth, setOtherWidth] = useState(wallpaper?.width_cm != null && !isStandardRollWidth(wallpaper.width_cm));
  const [length, setLength] = useState(wallpaper?.total_length_m != null ? String(wallpaper.total_length_m) : "");
  const [rapport, setRapport] = useState(wallpaper?.rapport_cm != null ? String(wallpaper.rapport_cm) : "");
  const [file, setFile] = useState<File | null>(null);
  const [flattened, setFlattened] = useState(!!wallpaper?.flattened);
  const [brightness, setBrightness] = useState(wallpaper?.brightness ?? 1);
  // The server's suggestion (spec 2026-12-20-wallpaper-auto-brightness): its value for the picture
  // in the form, and whether the slider is on it. A new oboy starts on it.
  const [autoValue, setAutoValue] = useState<number | null>(wallpaper?.brightness_auto ?? null);
  const [isAuto, setIsAuto] = useState(wallpaper ? !!wallpaper.brightness_is_auto : true);
  const [autoLoading, setAutoLoading] = useState(false);

  // A new photo (or the switch flipped for it): the slider starts from the server's suggestion,
  // measured on what the upload will store. No answer: the slider waits at 1 and the server decides.
  useEffect(() => {
    if (!file) return;
    let live = true;
    setIsAuto(true);
    setAutoValue(null);
    setBrightness(1);
    setAutoLoading(true);
    suggestWallpaperBrightness(file, flattened ? true : undefined, wallpaper?.id)
      .then((v) => { if (live) { setAutoValue(v); setBrightness(v); } })
      .catch(() => {})
      .finally(() => { if (live) setAutoLoading(false); });
    return () => { live = false; };
  }, [file, flattened]);

  function moveBrightness(v: number) {
    setBrightness(v);
    setIsAuto(false);
  }

  function backToAuto() {
    setIsAuto(true);
    if (autoValue != null) setBrightness(autoValue);
  }
  const [error, setError] = useState<FormError>(null);
  const [done, setDone] = useState(false);

  function reset() {
    setName(""); setPrice(""); setWidth(""); setOtherWidth(false); setLength(""); setRapport(""); setFlattened(false); setBrightness(1); setAutoValue(null); setIsAuto(true); setFile(null); setError(null); setDone(false);
  }

  const complete =
    !!name.trim() && Number.isInteger(Number(price)) && Number(price) > 0 &&
    Number(width) >= 30 && Number(width) <= 150 && Number(length) >= 1 && Number(length) <= 50 && (editing || !!file) &&
    // Optional: empty, or a repeat height of 1–200 cm.
    (!rapport.trim() || (Number(rapport) >= 1 && Number(rapport) <= 200));

  const save = useMutation({
    mutationFn: () => {
      const fields = {
        name: name.trim(), priceUzs: Number(price), widthCm: Number(width), totalLengthM: Number(length),
        rapportCm: rapport.trim() ? Number(rapport) : null,
      };
      // «Fotoni tekislash» is only sent when it changed: switching rewrites the picture on the server.
      // Brightness: the mode is always said outright (review 2026-12-21), so a value picked by
      // hand that happens to equal the suggestion stays the shop's own. On the suggestion: mode
      // "auto" and no value (the server applies it, and it follows the photo if it is evened out
      // later). The shop's own value: mode "manual" with it, 1 included. On an edit only what
      // changed is sent. A tone-only edit keeps an approved oboy approved.
      if (wallpaper) {
        const flat = flattened !== !!wallpaper.flattened ? { flattened } : {};
        let tone: { brightness?: number; brightnessMode?: "auto" | "manual" } = {};
        if (file) {
          tone = isAuto ? { brightnessMode: "auto" } : { brightness, brightnessMode: "manual" };
        } else if (isAuto) {
          tone = wallpaper.brightness_is_auto ? {} : { brightnessMode: "auto" };
        } else if (Math.abs(brightness - (wallpaper.brightness ?? 1)) >= 1e-3) {
          tone = { brightness, brightnessMode: "manual" };
        } else if (wallpaper.brightness_is_auto) {
          tone = { brightnessMode: "manual" };  // the same value, now the shop's own
        }
        return updateMyWallpaper(wallpaper.id, { ...fields, ...(file ? { file } : {}), ...flat, ...tone });
      }
      return uploadMyWallpaper({
        file: file as File, ...fields, ...(flattened ? { flattened } : {}),
        ...(isAuto ? { brightnessMode: "auto" as const } : { brightness, brightnessMode: "manual" as const }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: WALLPAPERS_KEY });
      // A rejected wallpaper goes back to review when edited; say so. Approved ones just close.
      if (editing && wallpaper!.status !== "rejected") {
        onOpenChange(false);
      } else {
        setDone(true);
      }
    },
    onError: (err) => setError(requestError(err, "seller.wallpapers.save_failed")),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
      title={editing ? t("seller.wallpapers.form_edit") : t("seller.wallpapers.form_new")}
      description={t("seller.wallpapers.form_hint")}
      themed
    >
      {done ? (
        <div className="space-y-4">
          <p role="status" className="text-sm text-ink">{t("seller.wallpapers.saved")}</p>
          <div className="flex justify-end">
            <Button type="button" onClick={() => { reset(); onOpenChange(false); }}>{t("seller.wallpapers.close")}</Button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            if (complete) save.mutate();
          }}
          className="space-y-4"
        >
          {canReplaceImage ? (
            <div>
              <label htmlFor="wp-image" className="block text-sm font-medium text-ink mb-1.5">{t("seller.wallpapers.image")}</label>
              <input id="wp-image" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs w-full" />
            </div>
          ) : (
            <p className="text-xs text-ink-muted">{t("seller.wallpapers.image_locked")}</p>
          )}

          <Input themed label={t("seller.wallpapers.name")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("seller.wallpapers.name_ph")} maxLength={120} />
          <PriceInput themed label={t("seller.wallpapers.price")} value={price} onValueChange={setPrice} placeholder="120000" />
          <div role="radiogroup" aria-label={t("seller.wallpapers.width")}>
            <span className="block text-sm font-medium text-ink mb-1.5">{t("seller.wallpapers.width")}</span>
            <div className="flex flex-wrap gap-1.5">
              {STANDARD_ROLL_WIDTHS_CM.map((w) => {
                const on = !otherWidth && Number(width) === w;
                return (
                  <button key={w} type="button" role="radio" aria-checked={on}
                    onClick={() => { setOtherWidth(false); setWidth(String(w)); }}
                    className={`min-h-[44px] px-3 rounded-xl border text-sm font-semibold ${on ? "border-brand bg-brand-tint text-accent" : "border-line text-ink"}`}>
                    {t("seller.wallpapers.width_cm", { w })}
                  </button>
                );
              })}
              <button type="button" role="radio" aria-checked={otherWidth}
                onClick={() => { setOtherWidth(true); if (isStandardRollWidth(Number(width))) setWidth(""); }}
                className={`min-h-[44px] px-3 rounded-xl border text-sm font-semibold ${otherWidth ? "border-brand bg-brand-tint text-accent" : "border-line text-ink"}`}>
                {t("seller.wallpapers.width_custom")}
              </button>
            </div>
          </div>
          {otherWidth && (
            <Input themed label={t("seller.wallpapers.width_custom_label")} type="number" min={30} max={150} step="any" value={width} onChange={(e) => setWidth(e.target.value)} helperText={t("seller.wallpapers.width_custom_hint")} />
          )}
          <Input themed label={t("seller.wallpapers.length")} type="number" min={1} max={50} step="any" value={length} onChange={(e) => setLength(e.target.value)} placeholder="10" />
          <Input themed label={t("seller.wallpapers.rapport")} type="number" min={1} max={200} step="any" value={rapport} onChange={(e) => setRapport(e.target.value)} placeholder="64" helperText={t("seller.wallpapers.rapport_hint")} />

          <FlattenPhotoField checked={flattened} onChange={setFlattened} />

          {(file || wallpaper) && (
            <BrightnessField
              value={brightness}
              onChange={moveBrightness}
              auto={isAuto}
              onAuto={backToAuto}
              autoLoading={autoLoading}
              file={file}
              baseUrl={wallpaper ? (wallpaper.brightness_base_url ?? wallpaper.url) : null}
            />
          )}

          {error && <p role="alert" className="text-sm text-red-500">{formErrorText(t, error)}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="soft" onClick={() => onOpenChange(false)}>{t("common.bekor")}</Button>
            <Button type="submit" disabled={!complete} loading={save.isPending}>{t("seller.wallpapers.save")}</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
