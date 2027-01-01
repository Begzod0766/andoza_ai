import type React from "react";
import { useTranslation } from "react-i18next";
import type { Part, Result } from "@/features/mebel/engine";
import { materialKey, partFingerprint } from "./labels";
import { CutListTable } from "@/features/mebel/ui/CutListTable";
import { EdgeTable } from "@/features/mebel/ui/EdgeTable";
import { BomPanel, type PricesState } from "@/features/mebel/ui/BomPanel";
import { FacadeOrder } from "@/features/mebel/ui/FacadeOrder";
import { PartDrawing } from "@/features/mebel/ui/PartDrawing";
import { HoleTable } from "@/features/mebel/ui/HoleTable";
import { AssemblyDrawing } from "@/features/mebel/ui/AssemblyDrawing";
import { partName } from "@/features/mebel/ui/format";
import { SheetPages } from "./SheetPages";

/** Paper is white: with the browser's "Background graphics" on it would take the page's own colour. */
export const WHITE_PAPER = "@media print { html, body { background: #fff !important } }";
/** The printout is landscape: a sheet is wider than tall. */
const PRINT_PAGE_CSS = `@page { size: A4 landscape; margin: 10mm } ${WHITE_PAPER}`;
/** What a part's drawing and its rows may take of that page: a little under the 190 mm inside its margins. */
const PAGE_HEIGHT = "188mm";

/**
 * The day theme's tokens, for paper: the tables the printout shares with the editor colour their
 * text with theme tokens, and a night theme must not print light ink on white.
 */
export const PRINT_TOKENS = {
  "--card": "255 255 255", "--card-soft": "244 241 251", "--ink": "17 24 39",
  "--ink-muted": "107 114 128", "--line": "232 228 244",
  "--accent": "30 64 175", "--warn": "180 83 9", "--ok": "4 120 87",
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

/**
 * What the PDF holds: the browser's print dialog saves this as a PDF. Hidden
 * on screen, the only thing shown when printing (the page hides the rest).
 */
export function PrintView({
  name, result, snapshot, trim, materialName, labelOf = (id: string) => id, cabinets = [], prices = "ready",
}: {
  name: string
  result: Result
  /** The cabinets in 3D as an image, drawn as the export menu opens. */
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
    <div data-testid="mebel-print" aria-hidden="true" className="hidden flex-col gap-6 px-6 pt-6 text-black print:flex" style={PRINT_TOKENS}>
      <style>{PRINT_PAGE_CSS}</style>
      <h1 className="text-xl font-bold">{t("mebel.print_title", { name })}</h1>
      {snapshot && <img src={snapshot} alt="" decoding="sync" className="max-h-[80mm] self-start" />}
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

      {/* The pages from here on stand in a plain block: right inside the printout's own column the
          browser prints a drawing at full size. First a page per sheet, for the saw. */}
      <div>
      {result.nesting.flatMap((n) => n.sheets.map((s, i) => (
        <SheetPages key={`${n.material}|${n.materialId}|${n.thickness}|${i}`} nest={n} nested={s} index={i} trim={trim}
          board={materialName(n.materialId) ?? t(`mebel.material.${n.material}`)} />
      )))}
      {/* Drilling: a page per drilled part (one for drawer box parts that are all alike), its drawing as
          large as the rows under it leave room for, then each cabinet's assembly drawing. */}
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
      {cabinets.map((c) => (
        <section key={c.id} data-testid="print-assembly" style={{ breakBefore: "page" }}>
          <AssemblyDrawing label={c.label} parts={result.parts.filter((p) => p.cabinetId === c.id)} print />
        </section>
      ))}
      </div>
    </div>
  );
}
