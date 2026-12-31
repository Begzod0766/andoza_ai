import { useTranslation } from "react-i18next";
import type { TKey } from "@/i18n";
import type { SaveState } from "@/features/mebel/projectSaver";

const TEXT: Record<SaveState, TKey> = {
  saved: "mebel.saved",
  saving: "mebel.saving",
  invalid: "mebel.not_saved_invalid",
  error: "mebel.sync.error",
  offline: "mebel.sync.offline",
  refused: "mebel.sync.refused",
  gone: "mebel.sync.gone",
  conflict: "mebel.sync.conflict",
};

/** How saving goes, in the editor's header; a save that failed can be tried again at once. */
export function SaveStatus({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  const { t } = useTranslation();
  const fine = state === "saved" || state === "saving";
  return (
    <span className="flex items-center gap-1.5">
      <span className={`text-xs ${fine ? "text-ink-muted" : "text-red-500"}`} role="status">{t(TEXT[state])}</span>
      {(state === "error" || state === "offline" || state === "refused") && (
        <button type="button" onClick={onRetry}
          className="whitespace-nowrap rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ink/10">
          {t("mebel.retry")}
        </button>
      )}
    </span>
  );
}
