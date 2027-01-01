import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import type { FacadeOrderLine } from "@/features/mebel/engine";
import { formatDecimal } from "@/lib/utils";
import { formatMm } from "./format";

const area = (l: FacadeOrderLine) => (l.length * l.width * l.qty) / 1e6;

/** The MDF fronts to order from a facade shop: per cabinet, size, count and area, and under a door where its hinges go. */
export function FacadeOrder({
  lines, labelOf, materialName,
}: { lines: FacadeOrderLine[]; labelOf(cabinetId: string): string; materialName(id: string | null): string | null }) {
  const { t } = useTranslation();
  const board = (l: FacadeOrderLine) => materialName(l.materialId) ?? t("mebel.bom.facade_mdf");
  const total = lines.reduce((n, l) => n + area(l), 0);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-bold text-ink">{t("mebel.facade_order")}</h3>
      <p className="text-xs text-ink-muted">{t("mebel.drill.mdf_hinge_note")}</p>
      <div className="overflow-x-auto">
        <table aria-label={t("mebel.facade_order")} className="w-full text-left text-xs sm:text-sm">
          <thead className="text-xs text-ink-muted">
            <tr>
              <th className="px-1 py-2 sm:px-2 font-medium">{t("mebel.cabinets")}</th>
              <th className="px-1 py-2 text-right sm:px-2 font-medium">{t("mebel.col.length")}</th>
              <th className="px-1 py-2 text-right sm:px-2 font-medium">{t("mebel.col.width")}</th>
              <th className="px-1 py-2 text-right sm:px-2 font-medium">{t("mebel.col.qty")}</th>
              <th className="hidden px-1 py-2 sm:table-cell sm:px-2 print:table-cell font-medium">{t("mebel.col.material")}</th>
              <th className="px-1 py-2 text-right sm:px-2 font-medium">{t("mebel.unit.m2")}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <Fragment key={l.id}>
                <tr className="border-t border-line">
                  <td className="px-1 py-2 sm:px-2 font-medium">
                    {labelOf(l.cabinetId)}
                    {/* on a phone the board's name has no column of its own: it would push the last one off the screen */}
                    <span className="block font-normal text-ink-muted [overflow-wrap:anywhere] sm:hidden print:hidden">{board(l)}</span>
                  </td>
                  <td className="px-1 py-2 text-right sm:px-2 tabular-nums">{formatMm(l.length)}</td>
                  <td className="px-1 py-2 text-right sm:px-2 tabular-nums">{formatMm(l.width)}</td>
                  <td className="px-1 py-2 text-right sm:px-2 tabular-nums">{l.qty}</td>
                  <td className="hidden px-1 py-2 sm:table-cell sm:px-2 print:table-cell">{board(l)}</td>
                  <td className="px-1 py-2 text-right sm:px-2 tabular-nums">{formatDecimal(area(l), 3)}</td>
                </tr>
                {l.hinges && (
                  <tr data-testid="hinge-row">
                    <td colSpan={6} className="px-1 pb-2 sm:px-2 text-xs tabular-nums text-ink-muted">
                      {t("mebel.drill.hinges", {
                        n: l.hinges.heights.length,
                        at: l.hinges.heights.map(formatMm).join(" / "),
                        // two doors: each one's side, the left door first
                        sides: l.hinges.sides.map((s) => t(`mebel.edge_side.${s}`)).join(", "),
                      })}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-line">
              <td colSpan={6} className="px-1 py-2 text-right sm:px-2 font-bold">{t("mebel.facade_total", { m2: formatDecimal(total, 3) })}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
