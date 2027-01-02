import { useTranslation } from "react-i18next";
import { useNamedFurniture, useShownFurniture } from "@/hooks/useShownFurniture";
import { useRoomStore } from "@/store/roomStore";
import { useRoomKind, useRoomStages } from "@/features/studio/useStageView";
import { furnitureStage, hiddenAt, type HiddenKind } from "@/lib/stageView";

/**
 * Over the 3D while it draws a stage, not the finished room (spec 2026-11-18): what this stage does
 * not have yet, and a tap back to the finished room. Shown only when something the room has is
 * actually hidden, so nobody wonders where their things went. `compact`: the phone's one line over
 * its bottom row (spec 2026-12-01). Up to two lines there: one line cut the sentence to «Bu bosqichda
 * santexnika jih…», in Russian to nothing at all (phone QA 2026-12-02 W3), so the button says only
 * «Tayyor xona» (named in full for a screen reader) and the text keeps the room.
 */
export function StageBanner({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const view = useRoomStore((s) => s.viewStage);
  const setViewStage = useRoomStore((s) => s.setViewStage);
  const furniture = useShownFurniture();
  const named = useNamedFurniture();
  const catalog = useRoomStore((s) => s.catalogFurniture);
  const electricals = useRoomStore((s) => s.electricals.length);
  const lights = useRoomStore((s) => s.lights.length);
  const railsAndMachines = useRoomStore((s) => s.towelRails.length + s.washers.length);
  const roomKind = useRoomKind();
  const stages = useRoomStages();
  if (view === "full") return null;

  const byId = new Map(catalog.map((c) => [c.id, c]));
  const fixtures = named.filter((f) => {
    const row = byId.get(f.furniture_id);
    return furnitureStage(row?.name_uz ?? f.name ?? f.furniture_id, row?.category, roomKind) === "jihozlar";
  }).length;
  const hidden = hiddenAt(view, stages, {
    electricals,
    fixtures: fixtures + railsAndMachines,
    lights,
    furniture: furniture.length - fixtures,
  });
  if (hidden.length === 0) return null;
  const names = hidden.map((k: HiddenKind) => t(`studio.stage_view.${k}`)).join(", ");
  return (
    <div role="status" className={`pointer-events-auto flex items-center gap-2 border border-line bg-card/95 text-ink shadow-md backdrop-blur ${
      compact ? "max-w-full rounded-[22px] py-0.5 pl-3 pr-0.5 text-[12px] leading-tight" : "rounded-full py-1.5 pl-3 pr-1.5 text-[12px]"}`}>
      <span className={compact ? "line-clamp-2 min-w-0" : undefined}>{t("studio.stage_view.hidden", { things: names })}</span>
      <button type="button" onClick={() => setViewStage("full")}
        aria-label={compact ? t("studio.stage_view.show_full") : undefined}
        className={`shrink-0 rounded-full px-3 text-[11px] font-semibold ${compact ? "studio-surface-button min-h-11 whitespace-nowrap" : "bg-brand py-1 text-white hover:opacity-90"}`}>
        {compact ? t("studio.stage_view.full") : t("studio.stage_view.show_full")}
      </button>
    </div>
  );
}
