import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useRoomStore } from "@/store/roomStore";
import type { TKey } from "@/i18n";
import {
  FLOOR_STRIPS, WALL_STRIPS, withFloorStrip, withWallStrip,
  type FloorStrip, type WallStrip,
} from "@/lib/demolition";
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
      className={`min-h-[36px] px-3 rounded-full border-2 text-xs font-semibold transition-colors ${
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
  const setDesignState = useRoomStore((s) => s.setDesignState);
  const targets = useMemo(() => getWallTargets(geometry), [geometry.walls]);
  const walls = demolition?.walls ?? {};

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-ink mb-1">{t("studio.dp.demontaj_title")}</h3>
        <p className="text-[11px] text-ink-muted leading-snug">{t("studio.dp.demontaj_text")}</p>
      </div>

      <div className="space-y-3">
        <span className="text-[10px] font-bold text-ink-muted uppercase tracking-widest block">
          {t("studio.dp.demontaj_walls")}
        </span>
        {targets.map((w) => (
          <StripChoice
            key={w.key}
            title={targetLabel(w)}
            // A wall with no choice of its own follows «Hamma devorlar» when that has one.
            noneLabel={w.key !== "ALL" && walls.ALL ? t("studio.dp.demontaj_as_all") : undefined}
            options={WALL_STRIPS}
            labels={WALL_LABEL}
            value={walls[w.key] ?? null}
            onPick={(v) => setDesignState({ demolition: withWallStrip(demolition, w.key, v) })}
          />
        ))}
      </div>

      <div className="space-y-3">
        <span className="text-[10px] font-bold text-ink-muted uppercase tracking-widest block">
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

      <p className="text-[11px] text-ink-muted leading-snug">{t("studio.dp.demontaj_hint")}</p>
    </section>
  );
}
