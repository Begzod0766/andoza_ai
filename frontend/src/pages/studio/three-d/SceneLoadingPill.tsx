import { useTranslation } from "react-i18next";

/**
 * The "3D sahna yuklanmoqda…" pill, centred over the 3D viewport. Pulls in nothing from three.js or
 * the 3D page, so the router can show it while that page's code is still downloading (StudioSceneFallback)
 * and the scene keeps showing the same pill while its files load (SceneLoadingOverlay).
 */
export function SceneLoadingPill({ progress }: { progress?: number }) {
  const { t } = useTranslation();
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
      <p
        role="status"
        className="rounded-full bg-black/60 px-4 py-2 text-sm font-semibold text-white shadow-panel backdrop-blur"
      >
        {t("studio.three_d.sahna_yuklanmoqda")}{progress != null && progress >= 1 && ` ${Math.round(progress)}%`}
      </p>
    </div>
  );
}

/**
 * The 3D tabs' Suspense fallback (router.tsx). It was the full-screen brand loader, which faded in late
 * and read as an empty screen under the studio's own header: on a phone the UI was up ~5 s before the
 * 3D page's code arrived, with nothing saying it was busy (mobile measure 2026-12-10). Now the viewport
 * says it is loading from the first frame.
 */
export function StudioSceneFallback() {
  return (
    <div className="relative h-full w-full">
      <SceneLoadingPill />
    </div>
  );
}
