import { AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatUZS } from "@/lib/utils";
import { intlLocale } from "@/i18n";
import type { ProjectSummaryNumbers } from "./summary";

export type SummaryTab = "nesting" | "edges" | "parts" | "bom" | "warnings";

const segment = "rounded-full px-2.5 py-1 text-sm font-semibold text-ink hover:bg-ink/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B84F5]/70";
const whole = `${segment} whitespace-nowrap`;

/**
 * Under the editor's header: sheets, edge banding, parts, price and warnings, always in view;
 * each opens the tab that explains it.
 */
export function SummaryBar({ summary: s, priceReady, onOpen }: {
  summary: ProjectSummaryNumbers;
  priceReady: boolean;
  onOpen: (tab: SummaryTab) => void;
}) {
  const { t } = useTranslation();
  const sheets = s.offcuts > 0
    ? `${t("mebel.summary.sheets", { count: s.sheets })} + ${t("mebel.summary.offcuts", { count: s.offcuts })}`
    : t("mebel.summary.sheets", { count: s.sheets });
  const priced = priceReady && s.total != null;
  const price = priced ? formatUZS(s.total!) : "—";
  // a total that leaves lines out is not the job's price
  const leftOut = priced && s.unpriced > 0 ? t("mebel.summary.unpriced", { count: s.unpriced }) : null;
  const dot = <span className="text-ink-muted" aria-hidden="true">·</span>;

  return (
    <div role="group" aria-label={t("mebel.summary.label")}
      className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-line bg-card px-3 py-1.5 print:hidden">
      <button type="button" className={whole} onClick={() => onOpen("nesting")}>{sheets}</button>
      {dot}
      <button type="button" className={whole} onClick={() => onOpen("edges")}>
        {t("mebel.summary.edge", { m: s.edgeMeters.toLocaleString(intlLocale(), { maximumFractionDigits: 1 }) })}
      </button>
      {dot}
      <button type="button" className={whole} onClick={() => onOpen("parts")}>{t("mebel.summary.parts", { count: s.parts })}</button>
      {dot}
      {/* a sum stays whole; the words after it may go to the next line */}
      <button type="button" className={`${segment} text-left`} onClick={() => onOpen("bom")}
        aria-label={`${t("mebel.summary.price_label")}: ${price}${leftOut ? `, ${leftOut}` : ""}`}>
        <span className="whitespace-nowrap">{price}</span>{leftOut && <>{" "}<span className="text-xs text-warn">{leftOut}</span></>}
      </button>
      {s.warnings > 0 && (
        <>
          {dot}
          <button type="button" onClick={() => onOpen("warnings")} aria-label={t("mebel.summary.warnings", { n: s.warnings })}
            className={`${whole} inline-flex items-center gap-1 text-warn`}>
            <AlertTriangle size={14} aria-hidden="true" />{s.warnings}
          </button>
        </>
      )}
    </div>
  );
}
