import { useTranslation } from "react-i18next";
import type { TKey } from "@/i18n";
import type { SaveState } from "@/features/mebel/projectSaver";
import { shortDateTime } from "./ProjectCard";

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

/**
 * How saving goes, in the editor's header; a save that failed can be tried again at once. `fromMemory`:
 * the project could not be read, and the copy shown is the one read then. That is not "Saved".
 */
export function SaveStatus({ state, onRetry, fromMemory, onReload }: {
  state: SaveState; onRetry: () => void; fromMemory: number | null; onReload: () => void;
}) {
  const { t } = useTranslation();
  const old = state === "saved" && fromMemory !== null;
  const fine = !old && (state === "saved" || state === "saving");
  return (
    <span className="flex items-center gap-1.5">
      <span className={`text-xs ${fine ? "text-ink-muted" : "text-red-500"}`} role="status">
        {old ? t("mebel.sync.old_copy", { time: shortDateTime(new Date(fromMemory).toISOString()) }) : t(TEXT[state])}
      </span>
      {(old || state === "error" || state === "offline" || state === "refused") && (
        <button type="button" onClick={old ? onReload : onRetry}
          className="whitespace-nowrap rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ink/10">
          {t("mebel.retry")}
        </button>
      )}
    </span>
  );
}
