import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useRoomStore } from "@/store/roomStore";
import type { TKey } from "@/i18n";
import {
  FLOOR_STRIPS, WALL_STRIPS, withFloorStrip, withWallStrip, withWallStripHeight,
  type FloorStrip, type WallStrip,
} from "@/lib/demolition";
import { acceptSuggestion, dismissSuggestion } from "@/lib/demolitionSuggestions";
import { oldWallOf } from "@/lib/existingFinish";
import { getWallTargets, targetLabel } from "./shared";

const WALL_LABEL: Record<WallStrip, TKey> = {
  paint_wallpaper: "studio.dp.demontaj_wall_finish",
  tile: "studio.dp.demontaj_tile",
};
const FLOOR_LABEL: Record<FloorStrip, TKey> = {
  board: "studio.dp.demontaj_floor_board",
  tile: "studio.dp.demontaj_tile",
};

/** One row of choices: «yo'q» and each old finish. */
function StripChoice<K extends string>({ title, noneLabel, options, labels, value, onPick }: {
  title: string;
  /** The first chip's name: «Yo'q», or «Umumiydek» on a wall that follows «Hamma devorlar». */
  noneLabel?: string;
  options: readonly K[];
  labels: Record<K, TKey>;
  value: K | null;
  onPick: (value: K | null) => void;
}) {
  const { t } = useTranslation();
  const chip = (key: string, active: boolean, label: string, onClick: () => void) => (
    <button
      key={key}
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={`min-h-11 px-3 rounded-full border-2 text-xs font-semibold transition-colors ${
        active ? "border-brand bg-brand/10 text-ink" : "border-line text-ink-muted hover:border-brand/40"
      }`}
    >
      {label}
    </button>
  );
  return (
    // The wall's name and its chips share a row where they fit in the full-width sheet (2026-12-07); the chips
    // drop below the name together when they don't.
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span className="min-w-[3.5rem] text-xs text-ink-muted font-medium">{title}</span>
      <div role="radiogroup" aria-label={title} className="flex flex-wrap gap-1.5">
        {chip("none", value === null, noneLabel ?? t("studio.dp.demontaj_none"), () => onPick(null))}
        {options.map((o) => chip(o, value === o, t(labels[o] as TKey), () => onPick(o)))}
      </div>
    </div>
  );
}

/**
 * «Demontaj» (2026-12-06, part C): the old finish the client strips before the renovation — per wall
 * (or all of them) and for the floor. Nothing is drawn in 3D; the choice goes to
 * designState.demolition, which the estimate prices by the walls' net area and the floor's, and
 * then adds carting the debris away.
 */
export function DemontajSection() {
  const { t } = useTranslation();
  const geometry = useRoomStore((s) => s.geometry);
  const demolition = useRoomStore((s) => s.designState.demolition ?? null);
  const designState = useRoomStore((s) => s.designState);
  const existingFinish = designState.existingFinish;
  const suggestions = designState.demolitionSuggestions;
  const setDesignState = useRoomStore((s) => s.setDesignState);
  const targets = useMemo(() => getWallTargets(geometry), [geometry.walls]);
  const walls = demolition?.walls ?? {};

  // «AI taklifi» rows: unticked until the user accepts; only a ticked one is in `demolition` (and priced).
  const rows = [
    ...Object.entries(suggestions?.walls ?? {}).map(([id, strip]) => ({
      key: `wall:${id}`,
      label: (() => { const w = targets.find((x) => x.key === id); return w ? targetLabel(w) : id; })(),
      strip: t(WALL_LABEL[strip] as TKey),
    })),
    ...(suggestions?.floor
      ? [{ key: "floor", label: t("studio.shared.pol"), strip: t(FLOOR_LABEL[suggestions.floor] as TKey) }]
      : []),
  ];

  // A manual «Plitka» over an old tile with a known height strips only that high.
  const pickWall = (key: string, v: WallStrip | null) => {
    let next = withWallStrip(demolition, key, v);
    const mm = v === "tile" && existingFinish ? oldWallOf(existingFinish, key) : undefined;
    if (mm?.kind === "tile" && mm.tileHeightMm != null) next = withWallStripHeight(next, key, mm.tileHeightMm);
    setDesignState({ demolition: next });
  };

  const individual = targets.filter(w => w.key !== "ALL");
  const overrides = individual.filter(w => walls[w.key]).length;
  const wallChoice = (w: (typeof targets)[number]) => (
    <StripChoice
      key={w.key}
      title={targetLabel(w)}
      // A wall with no choice of its own follows «Hamma devorlar» when that has one.
      noneLabel={w.key !== "ALL" && walls.ALL ? t("studio.dp.demontaj_as_all") : undefined}
      options={WALL_STRIPS}
      labels={WALL_LABEL}
      value={walls[w.key] ?? null}
      onPick={(v) => pickWall(w.key, v)}
    />
  );

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-ink mb-1">{t("studio.dp.demontaj_title")}</h3>
        <p className="text-[13px] text-ink-muted leading-snug">{t("studio.dp.demontaj_text")}</p>
      </div>

      {rows.length > 0 && (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.key} className="flex items-center gap-1 rounded-xl border border-line pl-2">
              {/* One line (QA 2026-12-10): the row, its badge and «Kerak emas» side by side, no empty band. */}
              <label className="flex flex-1 min-w-0 items-center gap-2 min-h-[44px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={false}
                  onChange={() => setDesignState(acceptSuggestion(designState, r.key))}
                  aria-label={`${r.label}: ${r.strip}`}
                  className="h-5 w-5 shrink-0 accent-brand"
                />
                <span className="shrink-0 text-xs font-medium text-ink">{r.label}</span>
                <span className="min-w-0 truncate text-xs text-ink-muted">{r.strip}</span>
                <span className="shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-semibold text-ink">
                  {t("studio.dp.ai_suggestion")}
                </span>
              </label>
              <button
                type="button"
                onClick={() => setDesignState(dismissSuggestion(designState, r.key))}
                className="shrink-0 min-h-[44px] px-3 text-xs font-semibold text-ink-muted hover:text-ink"
              >
                {t("studio.dp.ai_suggestion_dismiss")}
              </button>
            </div>
          ))}
          <p className="text-[13px] text-ink-muted leading-snug">{t("studio.dp.ai_suggestion_hint")}</p>
        </div>
      )}

      <div className="space-y-3">
        <span className="text-xs font-semibold text-ink-muted block">
          {t("studio.dp.demontaj_walls")}
        </span>
        {targets.filter(w => w.key === "ALL").map(wallChoice)}
        {individual.length > 0 && (
          <details className="rounded-xl border border-line px-3">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-accent">
              {t("studioControls.individual")}
              {overrides > 0 && (
                <span className="block text-xs font-normal text-ink-muted">{t("studioControls.chosen", { count: overrides })}</span>
              )}
            </summary>
            <div className="space-y-4 pb-3">{individual.map(wallChoice)}</div>
          </details>
        )}
      </div>

      <div className="space-y-3">
        <span className="text-xs font-semibold text-ink-muted block">
          {t("studio.dp.demontaj_floor")}
        </span>
        <StripChoice
          title={t("studio.shared.pol")}
          options={FLOOR_STRIPS}
          labels={FLOOR_LABEL}
          value={demolition?.floor ?? null}
          onPick={(v) => setDesignState({ demolition: withFloorStrip(demolition, v) })}
        />
      </div>

      <p className="text-[13px] text-ink-muted leading-snug">{t("studio.dp.demontaj_hint")}</p>
    </section>
  );
}
