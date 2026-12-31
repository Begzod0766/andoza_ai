import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { NestResult } from "@/features/mebel/engine";
import { SheetDrawing } from "./SheetDrawing";
import { formatMm, sheetsText } from "./format";
import { PAPER, PAPER_MUTED } from "./paper";

/** The cutting layout: per board, its sheets drawn to scale, and the parts that fit none. */
export function NestingPanel({
  nesting, trim, selectedPartId, onSelect, materialName,
}: {
  nesting: NestResult[]
  trim: number
  selectedPartId: string | null
  onSelect(partId: string): void
  materialName(id: string | null): string | null
}) {
  const { t } = useTranslation();
  const [showCuts, setShowCuts] = useState(false);
  if (nesting.length === 0) return <p className="text-sm text-ink-muted">{t("mebel.nest.empty")}</p>;
  return (
    <div className="flex flex-col gap-5">
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={showCuts} onChange={(e) => setShowCuts(e.target.checked)} />
        {t("mebel.nest.show_cuts")}
      </label>
      {nesting.map((n) => {
        const name = materialName(n.materialId) ?? t(`mebel.material.${n.material}`);
        return (
          <section key={`${n.material}|${n.materialId}|${n.thickness}`} className="flex flex-col gap-3">
            <h3 className="text-sm font-bold text-ink">
              {t("mebel.nest.summary", {
                name, t: formatMm(n.thickness), bins: sheetsText(n), p: Math.round(n.utilization * 100),
              })}
            </h3>
            {/* an offcut's size is known */}
            {n.sheetGuessed && (n.unplaced.length > 0 || n.sheets.some((s) => !s.stockId)) && (
              <p role="alert" className="rounded-xl bg-warn/10 px-3 py-2 text-sm text-ink">
                {t("mebel.nest.sheet_guessed", { l: n.sheet.length, w: n.sheet.width })}
              </p>
            )}
            {n.otherThickness && (
              <p data-testid="other-thickness" className="text-xs text-ink-muted">
                {t("mebel.nest.other_thickness", {
                  count: n.otherThickness.count, has: n.otherThickness.thicknesses.map(formatMm).join(" / "), t: formatMm(n.thickness),
                })}
              </p>
            )}
            {n.unplaced.length > 0 && (
              <div className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-500">
                <p className="font-semibold">{t("mebel.nest.unplaced_title")}</p>
                <ul>
                  {n.unplaced.map((id) => <li key={id}>{`${id} — ${t("mebel.nest.unplaced_reason")}`}</li>)}
                </ul>
              </div>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {n.sheets.map((s, i) => {
                const label = `${s.stockId ? `${t("mebel.offcuts.bin", { l: s.size.length, w: s.size.width })} · ` : ""}${t("mebel.nest.sheet_label", { i: i + 1, n: n.sheets.length, p: Math.round(s.utilization * 100) })}`;
                return (
                  <figure key={i} className={PAPER}>
                    <figcaption className={`mb-1 text-xs ${PAPER_MUTED}`}>{label}</figcaption>
                    <SheetDrawing sheet={n.sheet} material={n.material} nested={s} trim={n.trim ?? trim} showCuts={showCuts}
                      selectedPartId={selectedPartId} onSelect={onSelect} label={`${name} ${formatMm(n.thickness)} — ${label}`} />
                  </figure>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
