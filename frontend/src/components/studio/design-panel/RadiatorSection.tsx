import { useEffect, useRef } from "react";
import { nanoid } from "nanoid";
import { useTranslation } from "react-i18next";
import { useRoomStore } from "@/store/roomStore";
import type { Radiator } from "@/store/types";
import { wallNumber } from "@/lib/wallLabel";
import { wallWalk } from "@/lib/plumbingRuns";
import { computeFloorArea } from "@/store/utils/geometryHelpers";
import {
  M2_PER_SECTION, RADIATOR_MAX_SECTIONS, RADIATOR_MIN_SECTIONS,
  autoRadiators, saneRadiators, suggestedSections, windowSpots,
} from "@/lib/radiator";
import { onPanelFocus, takePanelFocus } from "@/lib/panelFocus";

/**
 * "Isitish" — the room's heating radiators (part D, 2026-12-06), in the Montaj stage. One tap puts
 * one under each window with the sections the room's area wants (one per ~1.8 m²); each radiator's
 * wall, place and sections can be changed. The estimate prices what is listed here.
 */
export function RadiatorSection({ first = false }: {
  /** It leads the panel (Montaj with no electrical points): no rule and gap above it. */
  first?: boolean;
} = {}) {
  const { t } = useTranslation();
  const geometry = useRoomStore((s) => s.geometry);
  const raw = useRoomStore((s) => s.designState.radiators);
  const setDesignState = useRoomStore((s) => s.setDesignState);

  const radiators = saneRadiators(raw, geometry);
  const walk = wallWalk(geometry);
  const areaM2 = computeFloorArea(geometry) / 1e6;
  const wanted = suggestedSections(areaM2);
  const placed = radiators.reduce((n, r) => n + r.sections, 0);
  const hasWindows = windowSpots(geometry).length > 0;

  // The wall ring's «Isitish» opens the Montaj panel for this section: bring it into view when it sits below
  // the electrical points (phone QA 2026-12-07).
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const show = () => sectionRef.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
    if (takePanelFocus("radiator")) show();
    return onPanelFocus("radiator", show);
  }, []);

  const save = (next: Radiator[]) => setDesignState({ radiators: next });
  const patch = (id: string, p: Partial<Radiator>) => save(radiators.map((r) => (r.id === id ? { ...r, ...p } : r)));

  function addOnWall() {
    const longest = walk.reduce<(typeof walk)[number] | null>((a, b) => (!a || b.lengthM > a.lengthM ? b : a), null);
    if (!longest) return;
    const sections = Math.min(RADIATOR_MAX_SECTIONS, Math.max(3, wanted - placed));
    save([...radiators, { id: nanoid(), wallId: longest.id, positionMm: Math.round(longest.lengthM * 500), sections }]);
  }

  return (
    <section ref={sectionRef} className={`space-y-3 ${first ? "" : "mt-6 pt-4 border-t border-line"}`} aria-labelledby="radiator-title" data-testid="radiator-section">
      <div>
        <h3 id="radiator-title" className="mb-1 text-sm font-semibold text-ink">{t("studio.dp.rad_title")}</h3>
        <p className="text-[11px] leading-snug text-ink-muted">
          {t("studio.dp.rad_hint", { area: Math.round(areaM2 * 10) / 10, count: wanted, per: M2_PER_SECTION })}
        </p>
      </div>

      {radiators.length > 0 && (
        <ul className="space-y-2">
          {radiators.map((r, i) => {
            const wall = walk.find((w) => w.id === r.wallId);
            const lengthMm = Math.round((wall?.lengthM ?? 0) * 1000);
            return (
              <li key={r.id} className="rounded-lg border border-line bg-card px-3 py-2 space-y-2" data-testid="radiator-item">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-ink">{t("studio.dp.rad_item", { n: i + 1 })}</span>
                  <button
                    type="button"
                    onClick={() => save(radiators.filter((x) => x.id !== r.id))}
                    className="text-[11px] font-medium text-red-500 hover:text-red-600"
                  >
                    {t("studio.dp.el_remove")}
                  </button>
                </div>
                {/* The app's chips, not the OS's native select: in the sheet that came up oversized
                    (phone QA 2026-12-07). They wrap on a room with many walls. */}
                <div>
                  <span className="mb-1 block text-[11px] text-ink-muted">{t("studio.dp.rad_wall_label")}</span>
                  <div role="radiogroup" aria-label={t("studio.dp.rad_wall_label")} className="flex flex-wrap gap-1.5">
                    {walk.map((w) => {
                      const active = w.id === r.wallId;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => { if (!active) patch(r.id, { wallId: w.id, positionMm: Math.round(w.lengthM * 500) }); }}
                          className={`min-h-[32px] px-3 rounded-full border-2 text-xs font-semibold transition-colors ${
                            active ? "border-brand bg-brand/10 text-ink" : "border-line text-ink-muted hover:border-brand/40"
                          }`}
                        >
                          {t("studio.dp.rad_wall", { wall: wallNumber(w.id) })}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {/* The stepper keeps its size; where there is no room for both, the label goes on a line of its
                    own above it. «+» ran past the card's edge (phone QA 2026-12-06 #5). */}
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span className="whitespace-nowrap text-[11px] text-ink-muted">{t("studio.dp.rad_sections")}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={t("studio.dp.rad_less")}
                      disabled={r.sections <= RADIATOR_MIN_SECTIONS}
                      onClick={() => patch(r.id, { sections: r.sections - 1 })}
                      className="w-8 h-8 rounded-full border border-line text-ink disabled:opacity-40"
                    >−</button>
                    <span className="min-w-6 text-center text-sm tabular-nums text-ink" data-testid="radiator-sections">{r.sections}</span>
                    <button
                      type="button"
                      aria-label={t("studio.dp.rad_more")}
                      disabled={r.sections >= RADIATOR_MAX_SECTIONS}
                      onClick={() => patch(r.id, { sections: r.sections + 1 })}
                      className="w-8 h-8 rounded-full border border-line text-ink disabled:opacity-40"
                    >+</button>
                  </span>
                </div>
                {lengthMm > 0 && (
                  <label className="block">
                    <span className="flex justify-between text-[11px] text-ink-muted mb-0.5">
                      <span>{t("studio.dp.rad_position")}</span>
                      <span className="tabular-nums text-ink">{Math.round(r.positionMm / 10)} {t("studio.dp.unit_cm")}</span>
                    </span>
                    <input
                      type="range" min={0} max={lengthMm} step={10} value={Math.min(lengthMm, Math.max(0, r.positionMm))}
                      onChange={(e) => patch(r.id, { positionMm: Number(e.target.value) })}
                      className="w-full accent-brand"
                    />
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="grid grid-cols-1 gap-2">
        {radiators.length === 0 && hasWindows && (
          <button
            type="button"
            onClick={() => save(autoRadiators(geometry, nanoid))}
            className="w-full py-2 text-xs font-semibold text-white bg-brand rounded-card"
          >
            {t("studio.dp.rad_auto")}
          </button>
        )}
        <button
          type="button"
          onClick={addOnWall}
          className="w-full py-2 text-xs font-medium text-accent border border-line hover:border-brand/50 rounded-card transition-colors"
        >
          {t("studio.dp.rad_add")}
        </button>
      </div>
      {radiators.length > 0 && placed < wanted && (
        <p className="text-[11px] text-warn">{t("studio.dp.rad_short", { placed, count: wanted })}</p>
      )}
    </section>
  );
}
