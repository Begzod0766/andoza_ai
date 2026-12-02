import { useTranslation } from "react-i18next";

/**
 * Moving rooms is on (phone, owner's brief 2026-12-02 «B1»): its button went from the second row
 * over the 3D into the ⋮ menu, so the mode itself says so at the top of the view — «✥ Siljitish
 * rejimi · Tayyor» — and «Tayyor» turns it off.
 */
export function MoveModeBar({ onDone }: { onDone(): void }) {
  const { t } = useTranslation();
  return (
    <div data-testid="move-mode-bar" className="pointer-events-none absolute inset-x-3 top-16 z-30 flex justify-center">
      <div role="status" className="pointer-events-auto flex items-center gap-2 rounded-full bg-brand py-0.5 pl-3 pr-0.5 text-[13px] font-semibold text-white shadow-lg">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
          <path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />
        </svg>
        <span>{t("studio.three_d.siljitish_rejimi")}</span>
        <button type="button" onClick={onDone}
          className="h-11 min-w-11 rounded-full bg-white px-4 text-[13px] font-bold text-brand">
          {t("studio.three_d.siljitish_tayyor")}
        </button>
      </div>
    </div>
  );
}
