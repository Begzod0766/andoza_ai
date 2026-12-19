import { useTranslation } from "react-i18next";
import { Toggle } from "@/components/ui/Toggle";

/**
 * «Fotoni tekislash» on a wallpaper card (admin and the shop's own form).
 *
 * A shop's photo of a paper is often lit in bands — a bright strip under one edge, darker sides —
 * and the Studio repeats it every roll width, so the bands come back as a grid of «pillows» (prod
 * 2026-12-17, «Asl oboy»). The server can divide the photo's own light out, but that also softens
 * a pattern as large as that light. A new shop photo is measured on the server and evened out only
 * when it bands and is not stripes (backend app.tasks.wallpaper_flatten); the switch shows the
 * result and stays the shop's or admin's to change.
 */
export function FlattenPhotoField({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-start gap-3">
      <Toggle checked={checked} onChange={onChange} label={t("dokon.wp.flatten")} disabled={disabled} />
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{t("dokon.wp.flatten")}</p>
        <p className="text-xs text-ink-muted">{t("dokon.wp.flatten_hint")}</p>
      </div>
    </div>
  );
}
