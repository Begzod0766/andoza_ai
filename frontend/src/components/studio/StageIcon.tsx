import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BrickWall, CircleCheck, Hammer, Droplet, Grid3x3, Lightbulb, Paintbrush, PaintRoller, Plug, Sofa, Wrench, type LucideIcon } from "lucide-react";
import type { PhaseKey, RENO_STAGES } from "@/lib/phases";
import type { ViewStage } from "@/lib/stageView";

/** Each stage's icon (spec 2026-12-01): the closed pill is this icon and the stage's place, «4/9». */
const STAGE_ICONS: Record<PhaseKey | "full", LucideIcon> = {
  demontaj: Hammer,
  quvurlar: Wrench,
  suvoq: BrickWall,
  shpaklovka: PaintRoller,
  boyoq: Paintbrush,
  pol: Grid3x3,
  montaj: Plug,
  jihozlar: Droplet,
  chiroq: Lightbulb,
  mebel: Sofa,
  full: CircleCheck,
};

export function StageIcon({ stage, size }: { stage: PhaseKey | "full"; size: number }) {
  const Icon = STAGE_ICONS[stage] ?? CircleCheck;
  return <Icon size={size} aria-hidden="true" data-stage-icon={stage} className="shrink-0" />;
}

/**
 * The stages on a phone (spec 2026-11-18, laid out again 2026-12-01): one small pill saying which
 * stage the 3D draws (its icon and its place, «4/9»; the finished room is ✓ and «9/9»), opening the
 * room's stages and "Tayyor xona", each row its icon and full name. The desktop has the left stage
 * list instead; the phone's own list and pill were taken out earlier (2026-09-28, 2026-11-07) for
 * being in the way, so this stays one pill until tapped. On a phone it stands in the bottom row,
 * under the thumb, and its list rises above it (`opens="up"`).
 */
export function MobileStagePicker({ stages, view, onPick, onFull, onOpenChange, opens = "down", closed = false }: {
  stages: typeof RENO_STAGES;
  view: ViewStage;
  onPick: (phase: PhaseKey) => void;
  onFull: () => void;
  /** Told when the list opens or closes: the page lifts the pill over the 3D's own buttons while it is open. */
  onOpenChange?: (open: boolean) => void;
  /** Which way the list opens from the pill: up from the phone's bottom row, down from the top of the 3D. */
  opens?: "up" | "down";
  /** Shut the list while this is true: the room-type list beside it has opened, and the two would overlap. */
  closed?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpenState] = useState(false);
  const setOpen = (next: boolean | ((v: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(open) : next;
    if (value === open) return;
    setOpenState(value);
    onOpenChange?.(value);
  };
  useEffect(() => {
    if (closed) setOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when `closed` turns on
  }, [closed]);
  const full = t("studio.stage_view.full");
  const index = stages.findIndex((s) => s.key === view);
  const shown = view !== "full" && index >= 0 ? stages[index] : null;
  const current = shown ? t(shown.labelKey) : full;
  // "Tayyor xona" takes no place of its own: it is every stage done, N/N.
  const place = `${shown ? index + 1 : stages.length}/${stages.length}`;
  const handKey = stages.find((s) => s.key !== view)?.key;
  const item = (active: boolean) =>
    `flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] ${active ? "bg-brand text-white" : "text-ink hover:bg-card-soft"}`;
  const listPlace = opens === "up" ? "bottom-full mb-1.5" : "top-full mt-1";
  return (
    <div className="pointer-events-auto relative z-10 lg:hidden">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-tour="stage"
        aria-label={`${t("studio.stage_view.stage")}: ${current}`} title={current}
        className="flex h-11 min-w-11 items-center gap-1.5 rounded-full border border-line bg-card/95 px-3 text-[13px] font-semibold tabular-nums text-ink shadow-md backdrop-blur">
        <StageIcon stage={shown ? shown.key : "full"} size={18} />
        <span aria-hidden="true">{place}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"
          style={{ transform: (opens === "up") !== open ? "rotate(180deg)" : undefined }}><path d="M2 3.5l3 3 3-3" /></svg>
      </button>
      {open && (
        <div data-tour="stage-list" className={`absolute left-0 ${listPlace} w-52 space-y-0.5 rounded-xl border border-line bg-card p-1 shadow-xl`}>
          {stages.map((s) => (
            // The Studio tour's hand points at the first stage that is not the one shown.
            <button key={s.key} type="button" className={item(view === s.key)} data-tour-hand-at={s.key === handKey ? "" : undefined}
              onClick={() => { onPick(s.key); setOpen(false); }}><StageIcon stage={s.key} size={16} />{t(s.labelKey)}</button>
          ))}
          <button type="button" className={item(view === "full")}
            onClick={() => { onFull(); setOpen(false); }}><StageIcon stage="full" size={16} />{full}</button>
        </div>
      )}
    </div>
  );
}
