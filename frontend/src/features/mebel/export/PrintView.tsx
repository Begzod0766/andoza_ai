import type React from "react";
import { useTranslation } from "react-i18next";
import type { Part, Result } from "@/features/mebel/engine";
import { materialKey, partFingerprint } from "./labels";
import { CutListTable } from "@/features/mebel/ui/CutListTable";
import { EdgeTable } from "@/features/mebel/ui/EdgeTable";
import { BomPanel, type PricesState } from "@/features/mebel/ui/BomPanel";
import { SheetDrawing } from "@/features/mebel/ui/SheetDrawing";
import { FacadeOrder } from "@/features/mebel/ui/FacadeOrder";
import { PartDrawing } from "@/features/mebel/ui/PartDrawing";
import { HoleTable } from "@/features/mebel/ui/HoleTable";
import { AssemblyDrawing } from "@/features/mebel/ui/AssemblyDrawing";
import { formatMm, partName } from "@/features/mebel/ui/format";

/** The printout is landscape: a sheet is wider than tall. */
const PRINT_PAGE_CSS = "@page { size: A4 landscape; margin: 10mm }";
/** What a part's drawing and its rows may take of that page: a little under the 190 mm inside its margins. */
const PAGE_HEIGHT = "188mm";

/**
 * What the PDF holds: the browser's print dialog saves this as a PDF. Hidden
 * on screen, the only thing shown when printing (the page hides the rest).
 */
/**
 * The day theme's tokens, for paper: the tables the printout shares with the editor colour their
 * text with theme tokens, and a night theme must not print light ink on white.
 */
export const PRINT_TOKENS = {
  "--card": "255 255 255", "--card-soft": "244 241 251", "--ink": "17 24 39",
  "--ink-muted": "107 114 128", "--line": "232 228 244",
} as React.CSSProperties;

/** The drilled parts by page: drawer box parts made alike share one, every other part has its own. */
function drillPages(parts: Part[]): Part[][] {
  const pages = new Map<string, Part[]>();
  for (const p of parts) {
    if (!p.holes?.length) continue;
    const inBox = p.role === "drawer_side" || p.role === "drawer_end";
    const key = inBox ? `${p.role}|${partFingerprint(p, materialKey(p))}` : p.id;
    pages.set(key, [...(pages.get(key) ?? []), p]);
  }
  return [...pages.values()];
}

export function PrintView({
  name, result, snapshot, trim, materialName, labelOf = (id: string) => id, cabinets = [], prices = "ready",
}: {
  name: string
  result: Result
  /** The 3D view as an image, taken just before printing. */
  snapshot: string | null
  /** The sheet edge trim, drawn on each sheet. */
  trim: number
  materialName(id: string | null): string | null
  /** A cabinet's label (M1) for the door order. */
  labelOf?: (cabinetId: string) => string
  /** For the assembly drawings, one per cabinet. */
  cabinets?: { id: string; label: string }[]
  prices?: PricesState
}) {
  const { t } = useTranslation();
  const drilled = drillPages(result.parts);
  return (
    <div data-testid="mebel-print" aria-hidden="true" className="hidden flex-col gap-6 p-6 text-black print:flex" style={PRINT_TOKENS}>
      <style>{PRINT_PAGE_CSS}</style>
      <h1 className="text-xl font-bold">{t("mebel.print_title", { name })}</h1>
      {snapshot && <img src={snapshot} alt="" className="max-h-[80mm] self-start" />}
      <CutListTable groups={result.groups} showCut grouped={false} selectedPartId={null} onSelect={() => {}}
        materialName={(g) => materialName(g.materialId) ?? t(`mebel.material.${g.material}`)} />
      <EdgeTable totals={result.edgeTotals} materialName={materialName} />
      <BomPanel bom={result.bom} total={result.total} nesting={result.nesting} materialName={materialName} prices={prices} />

      {/* A part no sheet holds is on no sheet page below: say so up front. */}
      {result.nesting.some((n) => n.unplaced.length > 0) && (
        <section data-testid="print-unplaced" className="border-2 border-black p-3">
          <h2 className="text-lg font-bold">{t("mebel.nest.unplaced_title")}</h2>
          <ul>
            {result.nesting.flatMap((n) => n.unplaced).map((id) => (
              <li key={id}>{`${id} — ${t("mebel.nest.unplaced_reason")}`}</li>
            ))}
          </ul>
        </section>
      )}

      {result.facadeOrder.length > 0 && (
        <FacadeOrder lines={result.facadeOrder} labelOf={labelOf} materialName={materialName} />
      )}

      {/* One page per sheet, for the saw: the drawing, its parts and the cuts in order. */}
      {result.nesting.flatMap((n) => {
        const board = materialName(n.materialId) ?? t(`mebel.material.${n.material}`);
        return n.sheets.map((s, i) => {
          const label = `${s.stockId ? `${t("mebel.offcuts.bin", { l: s.size.length, w: s.size.width })} · ` : ""}${t("mebel.nest.sheet_label", { i: i + 1, n: n.sheets.length, p: Math.round(s.utilization * 100) })}`;
          return (
            <section key={`${n.material}|${n.materialId}|${n.thickness}|${i}`} data-testid="print-sheet"
              style={{ breakBefore: "page" }} className="flex flex-col gap-3">
              <h2 className="text-lg font-bold">{`${board} ${formatMm(n.thickness)} ${t("mebel.mm")} — ${label}`}</h2>
              {n.sheetGuessed && !s.stockId && (
                <p className="border-2 border-black p-2 text-sm font-bold">{t("mebel.nest.sheet_guessed", { l: n.sheet.length, w: n.sheet.width })}</p>
              )}
              <SheetDrawing sheet={n.sheet} material={n.material} nested={s} trim={n.trim ?? trim} showCuts print
                selectedPartId={null} onSelect={() => {}} label={label} />
              <div className="flex gap-8 text-sm">
                <table aria-label={t("mebel.nest.parts_on_sheet")} className="border-collapse">
                  <thead>
                    <tr>
                      <th className="border border-black px-2 py-1 text-left">{t("mebel.col.id")}</th>
                      <th className="border border-black px-2 py-1 text-right">{t("mebel.col.length")} × {t("mebel.col.width")}</th>
                      <th className="border border-black px-2 py-1">⟳</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.placements.map((p) => (
                      <tr key={p.partId}>
                        <td className="border border-black px-2 py-1">{p.partId}</td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">{`${formatMm(p.length)}×${formatMm(p.width)}`}</td>
                        <td className="border border-black px-2 py-1 text-center">{p.rotated ? "⟳" : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div>
                  <p className="font-bold">{t("mebel.nest.cut_order")}</p>
                  <ol className="columns-2 gap-6">
                    {s.cuts.map((c) => (
                      <li key={c.order} className="tabular-nums">
                        {t("mebel.nest.cut_line", {
                          n: c.order, dir: t(`mebel.nest.dir_${c.direction}`),
                          len: Math.round(Math.abs(c.x2 - c.x1) + Math.abs(c.y2 - c.y1)), off: formatMm(c.offset),
                        })}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </section>
          );
        });
      })}
      {/* Drilling: a page per drilled part (one for drawer box parts that are all alike), its drawing as
          large as the rows under it leave room for, then each cabinet's assembly drawing. The pages stand in
          a plain block: right inside the printout's own column the browser prints the drawing at full size. */}
      {drilled.length > 0 && <div>
        {drilled.map(([p, ...same]) => {
          const ids = [p, ...same].map((x) => x.id).join(", ");
          return (
            <section key={p.id} data-testid="print-part" style={{ breakBefore: "page", maxHeight: PAGE_HEIGHT }}
              className="flex flex-col gap-3 [&>:not(svg)]:shrink-0">
              <h2 className="text-lg font-bold">{`${ids} — ${partName(p.role, p.name)}`}</h2>
              <PartDrawing part={p} title={same.length > 0 ? `${p.id} (×${same.length + 1})` : p.id} print />
              <HoleTable part={p} print />
            </section>
          );
        })}
      </div>}
      {cabinets.map((c) => (
        <section key={c.id} data-testid="print-assembly" style={{ breakBefore: "page" }}>
          <AssemblyDrawing label={c.label} parts={result.parts.filter((p) => p.cabinetId === c.id)} />
        </section>
      ))}
    </div>
  );
}
