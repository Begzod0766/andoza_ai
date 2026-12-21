import { Redo2, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { redoRoom, undoRoom, useRoomHistory } from "@/lib/roomHistory";

/**
 * Undo and redo in the studio header (mobile QA 2026-11-11 #1). Until these, undo was Ctrl/⌘+Z
 * alone, which a phone does not have. Each is off while it has nothing to do. `floating`: over the
 * phone's 3D, in its bottom row under the thumb (spec 2026-12-01) — 44 px, on a card that stands
 * out from the scene.
 */
export function UndoRedoButtons({ floating = false, disabled = false }: { floating?: boolean; disabled?: boolean }) {
  const { t } = useTranslation();
  const { canUndo, canRedo } = useRoomHistory();
  const cls = floating
    ? "w-11 h-11 rounded-full bg-card/95 text-ink shadow-md ring-1 ring-line backdrop-blur flex items-center justify-center flex-shrink-0 transition-colors hover:bg-card-soft disabled:text-ink-muted disabled:opacity-60"
    : "w-10 h-10 rounded-full bg-card-soft text-ink flex items-center justify-center flex-shrink-0 transition-colors hover:bg-line disabled:opacity-35 disabled:hover:bg-card-soft";
  return (
    <div className="flex items-center gap-1 flex-shrink-0">
      <button type="button" className={cls} disabled={disabled || !canUndo} onClick={() => undoRoom()} aria-label={t("studio.page.undo")} title={t("studio.page.undo")}>
        <Undo2 size={18} aria-hidden="true" />
      </button>
      <button type="button" className={cls} disabled={disabled || !canRedo} onClick={() => redoRoom()} aria-label={t("studio.page.redo")} title={t("studio.page.redo")}>
        <Redo2 size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
