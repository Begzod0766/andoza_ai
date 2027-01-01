import { useTranslation } from "react-i18next";
import type { BomLine, NestResult } from "@/features/mebel/engine";
import { bomLabel, formatExact, formatMm, formatMoney, sheetsText } from "./format";
import { unpricedLines } from "./summary";

/** A phone is too narrow for four columns with sums in them: there the count and the price stand under the name. */
const wide = "hidden sm:table-cell print:table-cell";

/** Whether the workshop's price book is here to price by. */
export type PricesState = "ready" | "loading" | "failed";

/** Materials, hardware and services with their price; a line nobody priced says "unpriced" and stays
 *  out of the total, which tells how many it leaves out. Without the price book no price is shown. */
export function BomPanel({
  bom, total, nesting, materialName, prices = "ready", onReloadPrices,
}: {
  bom: BomLine[]
  total: number | null
  nesting: NestResult[]
  materialName(id: string | null): string | null
  prices?: PricesState
  /** Not on paper. */
  onReloadPrices?(): void
}) {
  const { t } = useTranslation();
  const ready = prices === "ready";
  const unpriced = ready ? unpricedLines(bom) : 0;
  const money = (n: number | null) => (ready ? formatMoney(n) : "—");
  const qty = (l: BomLine) => `${formatExact(l.qty)} ${t(`mebel.unit.${l.unit}`)}`;
  const missing = (n: number | null) => (ready && n == null ? "text-warn" : "");
  return (
    <div className="flex flex-col gap-3">
      {prices === "loading" && <p data-testid="prices-missing" aria-live="polite" className="break-after-avoid text-sm text-ink-muted">{t("mebel.sync.prices_loading")}</p>}
      {prices === "failed" && (
        <p data-testid="prices-missing" role="alert" className="break-after-avoid rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-500">
          {t("mebel.sync.prices_failed")}{" "}
          {onReloadPrices && <button type="button" onClick={onReloadPrices} className="font-semibold underline">{t("mebel.retry")}</button>}
        </p>
      )}
      {/* on paper the table keeps with the line that says why it has no prices */}
      <ul className={`flex flex-wrap gap-2 text-xs text-ink-muted ${ready ? "" : "break-after-avoid"}`}>
        {nesting.map((n) => (
          <li key={`${n.material}|${n.materialId}|${n.thickness}`} className="rounded-full bg-card-soft px-3 py-1">
            {materialName(n.materialId) ?? t(`mebel.material.${n.material}`)} {formatMm(n.thickness)} {t("mebel.mm")}:{" "}
            {t("mebel.nest.sheets_used", { bins: sheetsText(n, false), p: Math.round(n.utilization * 100) })}
          </li>
        ))}
      </ul>
      <table aria-label={t("mebel.tab.bom")} className="w-full text-left text-sm">
        <thead className="text-xs text-ink-muted">
          <tr>
            <th className="px-2 py-2 font-medium">{t("mebel.col.material")}</th>
            <th className={`${wide} px-2 py-2 text-right font-medium`}>{t("mebel.col.qty")}</th>
            <th className={`${wide} px-2 py-2 text-right font-medium`}>{t("mebel.col.unit_price")}</th>
            <th className="px-2 py-2 text-right font-medium">{t("mebel.col.total")}</th>
          </tr>
        </thead>
        <tbody>
          {bom.map((l) => (
            <tr key={`${l.kind}|${l.label}|${l.materialId}`} className="border-t border-line">
              <td className="px-2 py-2">
                {bomLabel(l, materialName)}
                {/* the price goes to the next line whole; one wider than the column breaks, and does not widen the table */}
                <span className="block text-xs tabular-nums text-ink-muted sm:hidden print:hidden">
                  {qty(l)}
                  {l.unit !== "percent" && l.unitPrice != null && ready && <>{" "}<span className="inline-block">{`× ${money(l.unitPrice)}`}</span></>}
                </span>
              </td>
              <td className={`${wide} px-2 py-2 text-right tabular-nums`}>{qty(l)}</td>
              <td className={`${wide} whitespace-nowrap px-2 py-2 text-right tabular-nums ${missing(l.unitPrice)}`}>
                {l.unit === "percent" ? "" : money(l.unitPrice)}
              </td>
              <td className={`whitespace-nowrap px-2 py-2 text-right font-medium tabular-nums ${missing(l.total)}`}>
                {money(l.total)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-line">
            <td className="px-2 py-3 font-bold">
              {unpriced > 0 ? t("mebel.total_unpriced", { count: unpriced }) : t("mebel.total")}
            </td>
            <td className={wide} />
            <td className={wide} />
            <td className="whitespace-nowrap px-2 py-3 text-right font-bold tabular-nums">{money(total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
