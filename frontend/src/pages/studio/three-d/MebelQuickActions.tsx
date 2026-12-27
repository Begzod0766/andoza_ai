import type { TFunction } from "i18next";

/**
 * Mebelirovka quick actions — doors/windows editor + 3D model import. Split out of ThreeDPage.tsx — see
 * that file's header comment for the full picture.
 */
export function MebelQuickActions({ t, setElementsSheetOpen }: {
  t: TFunction;
  setElementsSheetOpen: (open: boolean) => void;
}) {
  return (
    // Reserve the first 88 px for the header and save status, then share
    // one row with the right-aligned 2D/3D switch.
    <div className="absolute top-[5.5rem] left-3 z-10 flex flex-col gap-2">
      <button
        onClick={() => setElementsSheetOpen(true)}
        title={t("studio.eshik_deraza_tahrirlash")}
        className="studio-surface-button studio-surface-icon flex min-h-11 max-w-[calc(100vw-8rem)] items-center gap-2 px-3 py-2 rounded-xl text-[12px] font-semibold"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="3" width="9" height="18" rx="1" />
          <circle cx="10.5" cy="12" r="0.8" fill="currentColor" />
          <rect x="16" y="6" width="5" height="7" rx="0.5" />
          <path d="M18.5 6v7M16 9.5h5" />
        </svg>
        {t('studio.three_d.eshik_deraza')}
      </button>
    </div>
  );
}
