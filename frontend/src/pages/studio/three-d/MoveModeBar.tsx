import { useTranslation } from "react-i18next";
import { useRoomMoveStore, type RoomMoveTool } from "@/store/roomMoveStore";

/**
 * Moving rooms is on (phone, owner's brief 2026-12-02 «B1»): its button went from the second row
 * over the 3D into the ⋮ menu, so the mode itself says so at the top of the view, and «Tayyor»
 * turns it off.
 *
 * The mode has two tools, picked here: «Siljitish» slides a room by its arrow, «O'lcham» moves a
 * wall by the dots on the floor. One at a time, so a press meant for the arrow never resizes the
 * room (prod QA 2026-12-03 — why the dots were taken away before).
 */
export function MoveModeBar({ onDone }: { onDone(): void }) {
  const { t } = useTranslation();
  const tool = useRoomMoveStore((st) => st.tool);
  const setTool = useRoomMoveStore((st) => st.setTool);
  const toolButton = (key: RoomMoveTool, label: string, icon: string) => (
    <button
      type="button"
      onClick={() => setTool(key)}
      aria-pressed={tool === key}
      className={`flex h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors ${
        tool === key ? "bg-white/25 text-white" : "text-white/75"
      }`}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        <path d={icon} />
      </svg>
      <span>{label}</span>
    </button>
  );
  return (
    <div data-testid="move-mode-bar" className="pointer-events-none absolute inset-x-3 top-16 z-30 flex justify-center">
      <div role="toolbar" aria-label={t("studio.three_d.siljitish_rejimi")}
        className="pointer-events-auto flex items-center gap-1 rounded-full bg-brand py-0.5 pl-1 pr-0.5 text-white shadow-lg">
        {toolButton("move", t("studio.three_d.siljitish_tool"),
          "M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3")}
        {toolButton("resize", t("studio.three_d.olcham_tool"),
          "M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3")}
        <button type="button" onClick={onDone}
          className="h-11 min-w-11 rounded-full bg-white px-4 text-[13px] font-bold text-brand">
          {t("studio.three_d.siljitish_tayyor")}
        </button>
      </div>
    </div>
  );
}
