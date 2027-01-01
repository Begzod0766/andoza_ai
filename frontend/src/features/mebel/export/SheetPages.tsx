import { useTranslation } from "react-i18next";
import type { NestedSheet, NestResult } from "@/features/mebel/engine";
import { SheetDrawing } from "@/features/mebel/ui/SheetDrawing";
import { formatMm } from "@/features/mebel/ui/format";
import { PARTS_WIDTH, sheetPage } from "./sheetPage";

const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
/** The first row, or cut, of the i-th of tables or pages of so many each. */
const startOf = (counts: number[], i: number) => sum(counts.slice(0, i));

/**
 * One sheet for the saw: its drawing, its parts beside it and the cuts in order under it, on one
 * page. Parts or cuts there is no room for go to pages of their own, each under the sheet's title
 * and each table under its heading.
 */
export function SheetPages({ nest, nested, index, trim, board }: {
  nest: NestResult; nested: NestedSheet; index: number; trim: number; board: string
}) {
  const { t } = useTranslation();
  const label = `${nested.stockId ? `${t("mebel.offcuts.bin", { l: nested.size.length, w: nested.size.width })} · ` : ""}${t("mebel.nest.sheet_label", { i: index + 1, n: nest.sheets.length, p: Math.round(nested.utilization * 100) })}`;
  const title = `${board} ${formatMm(nest.thickness)} ${t("mebel.mm")} — ${label}`;
  const note = nest.sheetGuessed && !nested.stockId
    ? t("mebel.nest.sheet_guessed", { l: nest.sheet.length, w: nest.sheet.width }) : "";
  const cuts = nested.cuts.map((c) => t("mebel.nest.cut_line", {
    n: c.order, dir: t(`mebel.nest.dir_${c.direction}`),
    len: Math.round(Math.abs(c.x2 - c.x1) + Math.abs(c.y2 - c.y1)), off: formatMm(c.offset),
  }));
  const page = sheetPage({
    parts: nested.placements.length, cuts: cuts.length, cutChars: Math.max(0, ...cuts.map((c) => c.length)),
    aspect: nested.size.length / nested.size.width, title: title.length, note: note.length,
  });

  const heading = <h2 className="mb-[3mm] text-lg font-bold">{title}</h2>;
  const cell = "border border-black px-1.5 py-0.5";
  const partsTable = (from: number, count: number) => (
    <table key={from} aria-label={t("mebel.nest.parts_on_sheet")} className="shrink-0 border-collapse whitespace-nowrap text-xs" style={{ width: `${PARTS_WIDTH}mm` }}>
      <thead>
        <tr>
          <th className={`${cell} text-left`}>{t("mebel.col.id")}</th>
          <th className={`${cell} text-right`}>{t("mebel.col.length")} × {t("mebel.col.width")}</th>
          <th className={cell}>⟳</th>
        </tr>
      </thead>
      <tbody>
        {nested.placements.slice(from, from + count).map((p) => (
          <tr key={p.partId}>
            <td className={cell}>{p.partId}</td>
            <td className={`${cell} text-right tabular-nums`}>{`${formatMm(p.length)}×${formatMm(p.width)}`}</td>
            <td className={`${cell} text-center`}>{p.rotated ? "⟳" : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  /** Tables of so many rows each, the first of them starting at row `from`. */
  const tables = (from: number, counts: number[]) =>
    counts.map((n, i) => partsTable(from + startOf(counts, i), n));
  /** So many cuts in order, the first of them the one at `from`. */
  const cutOrder = (from: number, count: number) => cuts.length > 0 && (
    <div className="text-[11px] leading-[14px]">
      <p className="text-sm font-bold">{t("mebel.nest.cut_order")}</p>
      <ol style={{ columns: page.cuts.columns, columnGap: "6mm" }}>
        {cuts.slice(from, from + count).map((line, i) => <li key={i} className="tabular-nums" style={{ breakInside: "avoid" }}>{line}</li>)}
      </ol>
    </div>
  );

  return (
    <section data-testid="print-sheet" style={{ breakBefore: "page" }}>
      {heading}
      {note && <p className="mb-[3mm] border-2 border-black p-2 text-sm font-bold">{note}</p>}
      <div className="flex items-start gap-[4mm]">
        <div className="min-w-0 flex-1">
          <SheetDrawing sheet={nest.sheet} material={nest.material} nested={nested} trim={nest.trim ?? trim} showCuts
            printHeight={page.drawing} selectedPartId={null} onSelect={() => {}} label={label} />
          {page.cuts.pages.length === 0 && <div className="mt-[3mm]">{cutOrder(0, cuts.length)}</div>}
        </div>
        {tables(0, page.beside)}
      </div>
      {page.after.map((counts, i) => (
        <div key={`p${i}`} data-testid="print-sheet-more" style={{ breakBefore: "page" }}>
          {heading}
          <div className="flex items-start gap-[4mm]">{tables(startOf(page.after.map(sum), i), counts)}</div>
        </div>
      ))}
      {page.cuts.pages.map((count, i) => (
        <div key={`c${i}`} data-testid="print-sheet-more" style={{ breakBefore: "page" }}>
          {heading}
          {cutOrder(startOf(page.cuts.pages, i), count)}
        </div>
      ))}
    </section>
  );
}
