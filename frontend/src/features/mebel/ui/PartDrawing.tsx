import { useTranslation } from "react-i18next";
import type { Part } from "@/features/mebel/engine";
import { edgeLabel, faceLabel, formatBand, formatMm } from "./format";
import { holeAt, labelRows, leftEnd } from "./drillLayout";

const FACE_FILL = { A: "#1f2937", B: "#9ca3af" } as const;
const GROOVE = "#1d4ed8";
const SLIDE = "#047857";
/** How wide a letter is taken to be, of its type size: a little over what the page's font needs. */
const LETTER = 0.62;

/** Words in lines of at most `max` letters; a longer word has a line to itself. */
function wrapWords(text: string, max: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines[lines.length - 1];
    if (last != null && last.length + 1 + word.length <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/**
 * One part from face A, to scale in mm, with its holes, grooves and a slide's line. Each edge carries its code,
 * its name in the cabinet and its band (drawn thick). Positions are given the way a workshop
 * measures them: dimensions along the bottom from the drawn left edge, and up the left side
 * from the bottom edge (L1), each value once and set in rows so no two labels overlap. A hole
 * in an end edge is a red ring on it; the end's own name says which edge that is.
 */
export function PartDrawing({ part, title = part.id, print = false }: {
  part: Part
  /** What the drawing is headed by; the part's id unless it stands for several alike. */
  title?: string
  print?: boolean
}) {
  const { t } = useTranslation();
  const L = part.finished.length;
  const W = part.finished.width;
  const font = Math.max(print ? 18 : 14, Math.min(28, Math.min(L, W) / 18));
  const dimFont = font * 0.7;
  const y = (v: number) => W - v;

  const holes = (part.holes ?? []).map((h) => ({ h, ...holeAt(part, h) }));
  const grooves = part.grooves ?? [];
  const uniq = (vs: number[]) => [...new Set(vs.map((v) => Math.round(v * 10) / 10))];
  const textWidth = (v: number) => formatMm(v).length * dimFont * 0.62 + dimFont * 0.6;
  const xs = uniq(holes.filter((p) => !p.edge).map((p) => p.x));
  const xRows = labelRows(xs, textWidth);
  const ys = uniq(holes.map((p) => p.y));
  const yRows = labelRows(ys, () => dimFont * 1.15);
  const xRowCount = Math.max(0, ...xRows) + 1;
  const yColWidth = Math.max(dimFont * 2, ...ys.map(textWidth));
  const yColCount = Math.max(0, ...yRows) + 1;

  const pad = Math.max(40, Math.min(L, W) * 0.12);
  // Over the part, from the bottom up: the note of each groove, or of the slide's line, in as many lines as the width takes; the
  // rear edge's name, on the title's line when both fit there; the title.
  const left = leftEnd(part.role);
  const right = left === "W1" ? "W2" : "W1";
  const edgeText = (code: keyof Part["edges"]) =>
    `${edgeLabel(part.role, code)}${part.edges[code] ? ` · ${formatBand(part.edges[code])} ${t("mebel.mm")}` : ""}`;
  const long = (s: string, size: number) => s.length * size * LETTER;
  const room = L + pad;
  const heading = `${title}  ${formatMm(L)}×${formatMm(W)}`;
  const titleFont = Math.min(font, room / (heading.length * LETTER));
  const edgeFont = font * 0.8;
  const noteLine = dimFont * 1.5;
  const line = part.slideLine;
  const notes = [
    ...grooves.map((g) => ({
      over: "groove", fill: GROOVE,
      text: t("mebel.drill.groove_note", { face: faceLabel(part.role, g.face), from: formatMm(g.fromBack), w: formatMm(g.width), d: formatMm(g.depth) }),
    })),
    ...(line == null ? [] : [{ over: "slide", fill: SLIDE, text: t("mebel.drill.slide_note", { face: faceLabel(part.role, "B"), from: formatMm(line) }) }]),
  ].flatMap(({ text, ...note }) => wrapWords(text, Math.floor(room / (dimFont * LETTER))).map((words) => ({ ...note, words })));
  const noteCount = notes.length;
  const rearY = -pad / 3 - noteCount * noteLine;
  const titleY = long(heading, titleFont) + long(edgeText("L2"), edgeFont) + font > L ? rearY - edgeFont * 1.3 : rearY;
  const padTop = pad + (-pad / 3 - titleY);
  const padBottom = pad + (xs.length ? xRowCount * dimFont * 1.3 : 0);
  const padLeft = pad + (ys.length ? yColCount * yColWidth : 0);
  const rowY = (row: number) => W + dimFont * 1.2 * (row + 1);
  const colX = (col: number) => -dimFont * 0.5 - col * yColWidth;

  // Bands lie along the edges, inside the finished size.
  const thick = font * 0.3;
  const bands = {
    L1: [0, W - thick / 2, L, W - thick / 2], L2: [0, thick / 2, L, thick / 2],
    [left]: [thick / 2, 0, thick / 2, W], [right]: [L - thick / 2, 0, L - thick / 2, W],
  } as Record<keyof Part["edges"], [number, number, number, number]>;
  // An end's name reads up the edge inside the part, clear of the dimensions outside it and
  // of the holes near its middle on a deep part.
  const endY = W > 400 ? W * 0.3 : W / 2;

  return (
    <svg viewBox={`${-padLeft} ${-padTop} ${L + padLeft + pad} ${W + padTop + padBottom}`} role="img"
      aria-label={`${title} — ${t("mebel.drill.holes")}`} className={`h-auto w-full ${print ? "min-h-0" : ""}`}>
      <rect x={0} y={0} width={L} height={W} fill="#fff" stroke="#111" strokeWidth={2} />
      {grooves.map((g, i) => (
        <g key={i} data-groove={g.face}>
          {/* dashed: sawn into the face turned away */}
          <rect x={0} y={g.fromBack} width={L} height={g.width} fill={g.face === "A" ? GROOVE : "none"} fillOpacity={0.35}
            stroke={GROOVE} strokeWidth={1.5} strokeDasharray={g.face === "A" ? undefined : "10 6"} />
        </g>
      ))}
      {line != null && (
        // the drawn top is L2, the lower edge of a drawer box; dashed: it is on the face turned away
        <g data-slide-line={line} stroke={SLIDE} strokeWidth={2}>
          <line x1={0} y1={line} x2={L} y2={line} strokeDasharray="14 7" />
          <line x1={L / 2} y1={0} x2={L / 2} y2={line} strokeWidth={1} />
          <text x={L / 2 + dimFont * 0.4} y={line / 2} dy={dimFont * 0.35} fontSize={dimFont} fill={SLIDE} stroke="none">{formatMm(line)}</text>
        </g>
      )}
      {notes.map(({ over, fill, words }, i) => (
        <text key={i} data-over={over} x={0} y={rearY + (i + 1) * noteLine} fontSize={dimFont} fill={fill}>{words}</text>
      ))}
      {(["L1", "L2", "W1", "W2"] as const).map((code) => {
        const band = part.edges[code];
        if (!band) return null;
        const [x1, y1, x2, y2] = bands[code];
        return (
          <line key={code} data-band={code} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={thick}
            stroke="#111" strokeOpacity={band.band === "hidden" ? 0.4 : 0.85} />
        );
      })}
      <text data-over="title" x={0} y={titleY} fontSize={titleFont} fill="#111" fontWeight={700}>{heading}</text>
      <text data-over="rear" data-end="L2" x={L} y={rearY} fontSize={edgeFont} fill="#555" textAnchor="end">{edgeText("L2")}</text>
      <text data-end="L1" x={0} y={W + padBottom - pad * 0.3} fontSize={font * 0.8} fill="#555">{edgeText("L1")}</text>
      {([[0, left], [L, right]] as const).map(([ex, code]) => (
        <text key={code} data-end={code} x={ex} y={endY} fontSize={font * 0.8} fill="#111" textAnchor="middle"
          transform={`rotate(-90 ${ex} ${endY})`} dy={ex === 0 ? font * 1.15 : -font * 0.8}>{edgeText(code)}</text>
      ))}
      {holes.map(({ h, x: hx, y: hy, edge }, i) => {
        const r = Math.max(h.diameter / 2, 4);
        return (
          <g key={i} data-hole={h.kind}>
            <circle cx={hx} cy={y(hy)} r={r}
              fill={edge ? "#fff" : h.face === "A" ? FACE_FILL.A : FACE_FILL.B}
              stroke={edge ? "#dc2626" : "#111"} strokeWidth={edge ? 3 : 1} />
          </g>
        );
      })}
      {xs.map((v, i) => (
        <g key={`x${v}`}>
          <line x1={v} y1={W} x2={v} y2={rowY(xRows[i]) - dimFont} stroke="#9ca3af" strokeWidth={1} strokeDasharray="4 3" />
          <text data-dim="x" data-at={v} data-row={xRows[i]} x={v} y={rowY(xRows[i])} fontSize={dimFont}
            textAnchor="middle" fill="#111">{formatMm(v)}</text>
        </g>
      ))}
      {ys.map((v, i) => (
        <g key={`y${v}`}>
          <line x1={0} y1={y(v)} x2={colX(yRows[i])} y2={y(v)} stroke="#9ca3af" strokeWidth={1} strokeDasharray="4 3" />
          <text data-dim="y" data-at={v} data-row={yRows[i]} x={colX(yRows[i])} y={y(v)} dy={dimFont * 0.35} fontSize={dimFont}
            textAnchor="end" fill="#111">{formatMm(v)}</text>
        </g>
      ))}
    </svg>
  );
}
