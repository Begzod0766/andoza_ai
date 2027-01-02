import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { appUpdate, useReloadReason } from "@/lib/appUpdate";
import { reloadSafely } from "@/lib/safeReload";

function subscribeConnection(notify: () => void) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

/**
 * A new version is ready (lib/appUpdate) and the studio is open: the user takes it when it suits,
 * the room saved first and its stage and undo history kept (lib/safeReload). Not saved: no update.
 * A pill low over the 3D, above the bottom buttons: a strip across the top covered the studio's
 * undo / redo / ? / ⋮ (phone QA 2026-11-24, #393 #10), and at 6rem its end lay on the ring of panel
 * buttons at the bottom right ("Rang", phone QA 2026-11-28, #405).
 */
export function AppUpdateBanner() {
  const { t } = useTranslation();
  const reason = useReloadReason();
  const offline = useSyncExternalStore(subscribeConnection, () => navigator.onLine === false);
  const [busy, setBusy] = useState(false);
  const [notSaved, setNotSaved] = useState(false);
  if (!reason) return null;
  const interrupted = reason === "interrupted";
  const onApply = async () => {
    if (navigator.onLine === false) return;
    setBusy(true);
    setNotSaved(false);
    const ok = await reloadSafely({ reload: () => {
      // The link can drop again while a room save is in flight.
      if (navigator.onLine !== false) appUpdate.apply();
    } });
    setBusy(false);
    if (!ok) setNotSaved(true);
  };
  return (
    <div
      role="status" data-update-banner=""
      className="fixed left-1/2 z-[1000] print:hidden flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-full bg-brand px-4 py-2 text-sm text-white shadow-lg bottom-[calc(env(safe-area-inset-bottom)+11rem)]"
    >
      <span>{offline ? t("app_update.offline") : notSaved ? t("app_update.not_saved")
        : interrupted ? t("app_update.interrupted") : t("app_update.banner")}</span>
      <button
        type="button"
        disabled={busy || offline}
        className="min-h-11 shrink-0 rounded-xl border border-current px-2 py-0.5 font-medium disabled:opacity-60"
        onClick={onApply}
      >
        {interrupted ? t("common.qayta_urinish") : t("app_update.apply")}
      </button>
    </div>
  );
}
