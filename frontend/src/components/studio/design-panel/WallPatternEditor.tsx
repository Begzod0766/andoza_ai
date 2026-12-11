import { useTranslation } from "react-i18next";
import { safeHex } from "@/lib/existingFinish";
import {
  ACCENT_KINDS, PATTERN_TYPES, clampPattern, defaultPattern, type PatternOrientation, type WallPattern,
} from "@/lib/wallPattern";
import { FINISH_CHIP, finishChipState } from "./ExistingFinishEditor";

const ORIENTATIONS: PatternOrientation[] = ["vertical", "horizontal"];
const NUM = "w-20 h-11 px-2 rounded-xl border border-line text-sm tabular-nums bg-transparent";

/**
 * «Naqsh» under a wall's kind chips (scan gap #4): none, stripes or panels; then the accent colour
 * and what it is, the strip width, the spacing (or panel width) in metres and the direction.
 */
export function WallPatternEditor({ base, pattern, onChange }: {
  base: string; pattern: WallPattern | undefined; onChange: (p: WallPattern | undefined) => void;
}) {
  const { t } = useTranslation();
  const write = (patch: Partial<WallPattern>) => onChange(clampPattern({ ...pattern!, ...patch }));
  const num = (v: string) => {
    const n = parseFloat(v.replace(",", "."));
    return Number.isFinite(n) ? n : undefined;
  };
  return (
    <div className="w-full flex flex-col gap-1.5 mt-1">
      <div role="group" aria-label={t("studio.existing_finish.pattern.title")} className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-ink-muted mr-1">{t("studio.existing_finish.pattern.title")}</span>
        <button type="button" aria-pressed={!pattern} onClick={() => onChange(undefined)}
          className={`${FINISH_CHIP} ${finishChipState(!pattern)}`}>
          {t("studio.existing_finish.pattern.none")}
        </button>
        {PATTERN_TYPES.map((k) => (
          <button key={k} type="button" aria-pressed={pattern?.type === k}
            onClick={() => { if (pattern?.type !== k) onChange(defaultPattern(k, base)); }}
            className={`${FINISH_CHIP} ${finishChipState(pattern?.type === k)}`}>
            {t(`studio.existing_finish.pattern.${k}`)}
          </button>
        ))}
      </div>
      {pattern && (
        <>
          <div role="group" aria-label={t("studio.existing_finish.pattern.accent_kind")} className="flex flex-wrap items-center gap-1.5">
            <input type="color" aria-label={t("studio.existing_finish.pattern.accent_color")} value={safeHex(pattern.accentColor)}
              onChange={(e) => write({ accentColor: e.target.value })}
              className="w-11 h-11 rounded-full border border-line cursor-pointer bg-transparent" />
            {ACCENT_KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={pattern.accentKind === k} onClick={() => write({ accentKind: k })}
                className={`${FINISH_CHIP} ${finishChipState(pattern.accentKind === k)}`}>
                {t(`studio.existing_finish.pattern.accent.${k}`)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {pattern.type === "stripes" && (
              <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                {t("studio.existing_finish.pattern.width")}
                <input type="number" inputMode="decimal" step="0.05" min="0.02" max="6" className={NUM}
                  value={pattern.accentWidthM ?? ""}
                  onChange={(e) => { const n = num(e.target.value); if (n !== undefined) write({ accentWidthM: n }); }} />
              </label>
            )}
            <label className="flex items-center gap-1.5 text-xs text-ink-muted">
              {t(pattern.type === "stripes" ? "studio.existing_finish.pattern.spacing" : "studio.existing_finish.pattern.panel_width")}
              <input type="number" inputMode="decimal" step="0.05" min="0.1" max="6" className={NUM}
                value={pattern.spacingM}
                onChange={(e) => { const n = num(e.target.value); if (n !== undefined) write({ spacingM: n }); }} />
            </label>
            <div role="group" aria-label={t("studio.existing_finish.pattern.direction")} className="flex gap-1.5">
              {ORIENTATIONS.map((o) => (
                <button key={o} type="button" aria-pressed={pattern.orientation === o} onClick={() => write({ orientation: o })}
                  className={`${FINISH_CHIP} ${finishChipState(pattern.orientation === o)}`}>
                  {t(`studio.existing_finish.pattern.${o}`)}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
