import { useTranslation } from "react-i18next";
import type { TKey } from "@/i18n";
import type { Part } from "@/features/mebel/engine";
import { edgeLabel, faceLabel, formatMm } from "./format";
import { holeAt, leftEnd } from "./drillLayout";

/** A printed part shares its page with its drawing: more rows than this stand in two halves side by side. */
const PRINT_ROWS = 8;

/** Every hole of a part: kind, face, position (mm from the drawn left and bottom edges, each
 *  named), diameter and depth (0 = through); then its grooves and a slide's line. */
export function HoleTable({ part, print = false }: { part: Part; print?: boolean }) {
  const { t } = useTranslation();
  // tight on a phone: the depth, last in the row, must be on the screen. The long kinds hold a soft
  // hyphen (\u00ad in the locales), at which they break only where the row does not fit.
  const count = (part.holes ?? []).length + (part.grooves ?? []).length + (part.slideLine == null ? 0 : 1);
  const halves = print && count > PRINT_ROWS;
  const cell = halves ? "border border-black px-1" : print ? "border border-black px-2 py-1" : "px-0.5 py-1.5 sm:px-2";
  const name = halves ? `${cell} whitespace-nowrap` : cell;
  const row = print ? "" : "border-t border-line";
  const from = (code: "L1" | "W1" | "W2") => t("mebel.drill.from_edge", { edge: edgeLabel(part.role, code) });
  const rows = [
    ...(part.holes ?? []).map((h) => ({ h, at: holeAt(part, h) })).map(({ h, at }, i) => (
      <tr key={i} className={row}>
        <td className={name}>{t(`mebel.drill.kinds.${h.kind}` as TKey)}</td>
        <td className={name}>{faceLabel(part.role, h.face)}</td>
        <td className={`${cell} text-right tabular-nums`}>{formatMm(at.x)}</td>
        <td className={`${cell} text-right tabular-nums`}>{formatMm(at.y)}</td>
        <td className={`${cell} text-right tabular-nums`}>{formatMm(h.diameter)}</td>
        <td className={`${cell} text-right tabular-nums`}>{h.depth === 0 ? t("mebel.drill.through") : formatMm(h.depth)}</td>
      </tr>
    )),
    ...(part.grooves ?? []).map((g, i) => (
      <tr key={`groove${i}`} data-testid="groove-row" className={row}>
        <td className={name}>{t("mebel.drill.kinds.groove")}</td>
        <td className={name}>{faceLabel(part.role, g.face)}</td>
        <td className={cell} colSpan={4}>
          {t("mebel.drill.groove_line", { from: formatMm(g.fromBack), w: formatMm(g.width), d: formatMm(g.depth) })}
        </td>
      </tr>
    )),
    ...(part.slideLine == null ? [] : [(
      <tr key="slide" data-testid="slide-line-row" className={row}>
        <td className={name}>{t("mebel.drill.kinds.slide_line")}</td>
        <td className={name}>{faceLabel(part.role, "B")}</td>
        <td className={cell} colSpan={4}>{t("mebel.drill.slide_line", { from: formatMm(part.slideLine) })}</td>
      </tr>
    )]),
  ];
  const table = (shown: typeof rows) => (
    <table aria-label={t("mebel.drill.holes")} className={`w-full text-left ${halves ? "text-xs" : print ? "text-sm" : "text-xs sm:text-sm"}`}>
      <thead className={`text-ink-muted ${print ? "text-xs" : "text-[11px] sm:text-xs"}`}>
        <tr>
          <th className={cell}>{t("mebel.drill.kind")}</th>
          <th className={cell}>{t("mebel.drill.face")}</th>
          <th className={`${cell} text-right`}>{from(leftEnd(part.role))}</th>
          <th className={`${cell} text-right`}>{from("L1")}</th>
          <th className={`${cell} text-right`}>Ø</th>
          <th className={`${cell} text-right`}>{t("mebel.drill.depth")}</th>
        </tr>
      </thead>
      <tbody>{shown}</tbody>
    </table>
  );
  if (!print) return <div className="overflow-x-auto">{table(rows)}</div>;
  if (!halves) return table(rows);
  const half = Math.ceil(rows.length / 2);
  return (
    <div className="grid grid-cols-2 items-start gap-3">
      {table(rows.slice(0, half))}
      {table(rows.slice(half))}
    </div>
  );
}
