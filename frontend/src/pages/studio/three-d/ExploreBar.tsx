import type { TFunction } from "i18next";
import type { ViewChoice } from "@/lib/viewPresets";

const exploreButton = "studio-surface-button min-h-11 min-w-11 rounded-full px-3 text-xs font-semibold";

/**
 * The buttons while a render's room is explored: walking, out, a picture and the gallery. Split out of ThreeDPage.tsx — see
 * that file's header comment for the full picture.
 */
export function ExploreBar({ t, explore, walk, setExplore, pickView, snapshotView, setRenderMode, setShowRender }: {
  t: TFunction;
  explore: "top" | "walk";
  walk: (detail: number) => void;
  setExplore: (explore: null) => void;
  pickView: (view: ViewChoice) => void;
  snapshotView: () => void;
  setRenderMode: (mode: "gallery") => void;
  setShowRender: (open: boolean) => void;
}) {
  return (
    <div className="fixed inset-x-2 bottom-[max(16px,env(safe-area-inset-bottom))] z-50 mx-auto flex w-fit max-w-[95vw] flex-wrap justify-center gap-1">
      {explore === "walk" && <>
        <button className={exploreButton} aria-label={t("renderExperience.back")} onClick={() => walk(-1)}>↓</button>
        <button className={exploreButton} aria-label={t("renderExperience.forward")} onClick={() => walk(1)}>↑</button>
      </>}
      <button className={exploreButton} aria-label={t("renderExperience.exit")} onClick={() => { walk(0); setExplore(null); pickView("overview"); }}>×</button>
      <button className={exploreButton} onClick={snapshotView}>{t("renderExperience.capture")}</button>
      <button className={exploreButton} onClick={() => {
        walk(0); setExplore(null); pickView("overview"); setRenderMode("gallery"); setShowRender(true);
      }}>{t("renderExperience.gallery")}</button>
    </div>
  );
}
