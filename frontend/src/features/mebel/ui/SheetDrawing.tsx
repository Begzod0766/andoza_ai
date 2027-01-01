import { useTranslation } from "react-i18next";
import type { NestedSheet, NestResult } from "@/features/mebel/engine";
import { formatMm } from "./format";
import { FULL, LEFTOVER, PRINT, SIZE, cutMarks, fitWords, turnedLine, type Spot } from "./sheetWords";

const FILL = { board: "#e8d5b5", back: "#f2efe9", facade: "#d6c4a8", selected: "#93c5fd" } as const;

/**
 * One sheet of the cutting layout, drawn to scale in mm: the sheet, its trim,
 * the parts (id, size, ⟳ when turned), the offcuts and, on request, the saw
 * cuts in order. The sheet's y runs up, as on the saw table, so the drawing
 * flips it. On paper (`printHeight`) it is plain black on white, and its type is
 * never smaller than can be read there. An offcut is drawn at its own size, with
 * no trim (a sawn edge needs none), on the screen in a frame of the whole sheet's
 * shape, its type and lines as large there as on a sheet.
 */
export function SheetDrawing({
  sheet, material, nested, trim, showCuts, selectedPartId, onSelect, label, printHeight,
}: {
  sheet: NestResult["sheet"]
  material: NestResult["material"]
  nested: NestedSheet
  trim: number
  showCuts: boolean
  selectedPartId: string | null
  onSelect(partId: string): void
  label: string
  /** On paper: how tall the drawing is there, mm. */
  printHeight?: number
}) {
  const { t } = useTranslation();
  const offcut = nested.stockId != null;
  const { length: L, width: W } = offcut ? nested.size : sheet;
  const edge = offcut ? 0 : trim;
  const k = offcut ? Math.max(L / sheet.length, W / sheet.width) : 1;
  const flipY = (y: number, h: number) => W - y - h;
  const print = printHeight != null;
  /** The least size on paper: a drawing with less than the page keeps the type it would have there. */
  const least = ([size, mm]: readonly [number, number]) =>
    Math.max(size * k, print ? (Math.min(mm, size * k * Math.min(FULL.width / L, FULL.height / W)) * W) / printHeight : 0);
  const font = (l: number, w: number) => Math.max(print ? least(PRINT.id) : 26 * k, Math.min(70 * k, Math.min(l, w) / 5));
  const ink = print ? "#000" : "#404040";

  const parts = nested.placements.map((p) => {
    const f = font(p.length, p.width);
    const id = `${p.partId}${p.rotated ? " ⟳" : ""}`;
    const size = `${formatMm(p.length)}×${formatMm(p.width)}`;
    const words = print ? fitWords(p, f, id, size) : { way: "two" as const, turned: false, long: 0, high: 0 };
    return { p, f, id, size, words, x: p.x + p.length / 2, y: flipY(p.y, p.width) + p.width / 2 };
  });
  const r = least(PRINT.circle);
  const cuts = nested.cuts.map((c) => ({ order: c.order, x1: c.x1, y1: W - c.y1, x2: c.x2, y2: W - c.y2 }));
  const marks = print && showCuts
    ? cutMarks(cuts, parts.map(({ x, y, words: { long, high, turned } }): Spot => ({ x, y, dx: (turned ? high : long) / 2, dy: (turned ? long : high) / 2 })), r)
    : cuts.map((c) => [(c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2]);
  const sawn = (c: (typeof cuts)[number]) => (
    <line key={`l${c.order}`} x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} stroke={print ? "#000" : "#dc2626"} strokeWidth={(print ? 5 : 4) * k} />
  );

  return (
    <svg viewBox={`0 0 ${L} ${W}`} role="img" aria-label={label} className="h-auto w-full"
      // on paper a number at the very edge stands over it whole
      style={{ overflow: print ? "visible" : undefined, maxHeight: print ? `${printHeight}mm` : undefined, aspectRatio: offcut && !print ? `${sheet.length} / ${sheet.width}` : undefined }}>
      <defs>
        <pattern id="mebel-hatch" width="40" height="40" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="40" stroke={print ? "#999" : "#cbd5e1"} strokeWidth="8" />
        </pattern>
      </defs>
      <rect x={0} y={0} width={L} height={W} fill="#fff" data-testid="sheet-outline" stroke={ink} strokeWidth={6 * k} />
      {edge > 0 && (
        <rect data-testid="sheet-trim" x={edge} y={edge} width={L - 2 * edge} height={W - 2 * edge} fill="none" stroke="#a3a3a3" strokeWidth={3} strokeDasharray="20 14" />
      )}

      {nested.offcuts.map((o, i) => {
        const y = flipY(o.y, o.width);
        const text = t("mebel.nest.offcut", { l: Math.round(o.length), w: Math.round(o.width) });
        const size = font(o.length, o.width) * LEFTOVER;
        const [cx, cy] = [o.x + o.length / 2, y + o.width / 2];
        return (
          <g key={`o${i}`}>
            <rect x={o.x} y={y} width={o.length} height={o.width} fill="url(#mebel-hatch)" />
            <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" fontSize={size} fill={print ? "#555" : "#64748b"}
              transform={print && turnedLine(o, size, text) ? `rotate(-90 ${cx} ${cy})` : undefined}>
              {text}
            </text>
          </g>
        );
      })}

      {parts.map(({ p, f, id, size, words: { way, turned }, x, y }) => {
        const selected = p.partId === selectedPartId;
        const up = turned ? `rotate(-90 ${x} ${y})` : undefined;
        return (
          <g key={p.partId} data-part-id={p.partId} onClick={() => onSelect(p.partId)} style={{ cursor: "pointer" }}>
            <rect x={p.x} y={flipY(p.y, p.width)} width={p.length} height={p.width}
              fill={print ? "#fff" : selected ? FILL.selected : FILL[material]} stroke={ink} strokeWidth={(print ? 4 : 3) * k} />
            <text x={x} y={way === "two" ? y - f * 0.55 : y} textAnchor="middle" dominantBaseline="middle"
              fontSize={f} fontWeight={700} fill="#111" transform={up}>
              {id}
              {way === "one" && <tspan dx={f * 0.5} fontSize={f * SIZE} fontWeight={400} fill="#333">{size}</tspan>}
            </text>
            {way === "two" && (
              <text x={x} y={y + f * 0.65} textAnchor="middle" dominantBaseline="middle" fontSize={f * SIZE} fill="#333" transform={up}>
                {size}
              </text>
            )}
          </g>
        );
      })}

      {/* on paper under all the numbers: none is crossed out by a later cut */}
      {showCuts && print && cuts.map(sawn)}
      {showCuts && cuts.map((c, i) => {
        const [x, y] = marks[i];
        return (
          <g key={`c${c.order}`} data-cut={c.order}>
            {!print && sawn(c)}
            <circle cx={x} cy={y} r={r} fill={print ? "#fff" : "#dc2626"} stroke={print ? "#000" : "none"} strokeWidth={4 * k} />
            <text x={x} y={y} textAnchor="middle" dominantBaseline="central"
              fontSize={least(PRINT.cut)} fontWeight={700} fill={print ? "#000" : "#fff"}>
              {c.order}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
