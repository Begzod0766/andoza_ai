import { useTranslation } from "react-i18next";

/**
 * «Taxminiy vizualizatsiya» (review 2026-12-21, 09-b): an AI render is drawn from the scene and a
 * prompt (backend app/routers/render.py) — the wallpaper's own texture is not passed, so its colour
 * and pattern are described, not copied. Every AI picture says so; the exact look is the Studio's 3D.
 *
 * `badge`: a short pill for a small card; `line`: the pill and one sentence why, under a big picture.
 */
export function AiEstimateNote({ variant = "badge", className = "" }: { variant?: "badge" | "line"; className?: string }) {
  const { t } = useTranslation();
  const pill = (
    <span
      title={t("render.taxminiy_izoh")}
      className="inline-flex max-w-full shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200"
    >
      <span aria-hidden>≈</span>
      <span className="truncate">{t("render.taxminiy")}</span>
    </span>
  );
  if (variant === "badge") return <span className={`flex ${className}`}>{pill}</span>;
  return (
    <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-snug text-gray-500 ${className}`}>
      {pill}
      <span>{t("render.taxminiy_izoh")}</span>
    </p>
  );
}
