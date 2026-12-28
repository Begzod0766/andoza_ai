import { AlertCircle, LoaderCircle, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

type Props = { progress?: number; drawn?: boolean; remaining?: number; retries?: (() => void)[] };

/** The router can show this before Three loads. Once a frame is visible,
 * keep the centre and all gestures free, except the explicit retry button. */
export function SceneLoadingPill({ progress = 0, drawn, remaining = 0, retries = [] }: Props) {
  const { t } = useTranslation();
  const failed = remaining === 0 && retries.length > 0;
  const percent = Math.min(99, Math.round(progress));
  const label = failed ? t("studio.three_d.failedModels", { remaining: retries.length })
    : remaining ? t("studio.three_d.pendingModels", { remaining })
    : t("studio.three_d.sahna_yuklanmoqda") + (percent > 0 ? ` ${percent}%` : "");
  return (
    <div data-testid="scene-load" className={"pointer-events-none absolute inset-x-0 z-10 flex justify-center px-2 " +
      (drawn ? "top-[calc(5.25rem+env(safe-area-inset-top))] [@media(max-height:480px)]:top-16" : "inset-y-0 items-center")}>
      <div className="relative flex max-w-full items-center gap-2 overflow-hidden rounded-2xl border border-white/30 bg-slate-950/80 px-3 text-xs font-semibold text-white shadow-lg backdrop-blur-md">
        {failed ? <AlertCircle aria-hidden size={16} className="shrink-0 text-amber-300" />
          : <LoaderCircle aria-hidden size={16} className="shrink-0 text-sky-200 motion-safe:animate-spin" />}
        <p className="py-2.5 tabular-nums" role="status" aria-atomic="true">{label}</p>
        {failed && <button type="button" data-testid="model-retry" onClick={() => retries.forEach(retry => retry())}
          className="pointer-events-auto flex min-h-11 items-center gap-1.5 text-sky-200">
          <RefreshCw size={14} aria-hidden />{t("common.qayta_urinish")}
        </button>}
        {!failed && !remaining && percent > 0 && <span aria-hidden className="absolute bottom-0 left-0 h-0.5 bg-sky-300 motion-safe:transition-[width]" style={{ width: percent + "%" }} />}
      </div>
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
