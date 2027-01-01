import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Part } from "@/features/mebel/engine";
import { edgeLabel, faceLabel, formatBand, formatMm } from "./format";
import { holeAt, labelRows, leftEnd } from "./drillLayout";
import { spread } from "./assembly";

const FACE_FILL = { A: "#1f2937", B: "#9ca3af" } as const;
const GROOVE = "#1d4ed8";
const SLIDE = "#047857";
/** How wide a letter is taken to be, of its type size: a little over what the page's font needs. */
const LETTER = 0.62;

/** The smallest the dimensions may be on the screen, px: a 2400 mm side on a phone is 300 px long. */
const READABLE = 10;
/** The dimensions' type size, of the drawing's own. */
const DIM = 0.7;

/** How wide the drawing is on the screen, px; 0 until it is there. */
function useDrawnWidth(on: boolean) {
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const svg = ref.current;
    if (!on || !svg) return;
    const measure = () => setWidth(svg.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(measure);
    seen.observe(svg);
    return () => seen.disconnect();
  }, [on]);
  return [ref, width] as const;
}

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
 * in an end edge is a red ring on it; the end's own name says which edge that is. Where the drawing
 * is small (a tall side on a phone) its type and lines grow until the dimensions can be read, and
 * those up the left side stand in one column, each with a line to its place.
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
  const y = (v: number) => W - v;

  const holes = (part.holes ?? []).map((h) => ({ h, ...holeAt(part, h) }));
  const grooves = part.grooves ?? [];
  const uniq = (vs: number[]) => [...new Set(vs.map((v) => Math.round(v * 10) / 10))];
  const xs = uniq(holes.filter((p) => !p.edge).map((p) => p.x));
  const ys = uniq(holes.map((p) => p.y));
  const ordinary = Math.max(print ? 18 : 14, Math.min(28, Math.min(L, W) / 18));
  /** What stands left and right of the part with type of a given size. */
  const beside = (font: number) => {
    const dimFont = font * DIM;
    const textWidth = (v: number) => formatMm(v).length * dimFont * 0.62 + dimFont * 0.6;
    const pad = Math.max(40, Math.min(L, W) * 0.12, font * 1.35);
    const yColWidth = Math.max(dimFont * 2, ...ys.map(textWidth));
    const grown = font > ordinary;
    const yRows = labelRows(ys, () => dimFont * 1.15);
    const yColCount = Math.max(0, ...yRows) + 1;
    const padLeft = grown ? (ys.length ? yColWidth + dimFont : dimFont) : pad + (ys.length ? yColCount * yColWidth : 0);
    // a dimension near the right end may reach past it
    const padRight = grown ? Math.max(dimFont, ...xs.map((v) => v + textWidth(v) / 2 - L)) : pad;
    return { dimFont, textWidth, pad, yColWidth, yRows, padLeft, padRight, grown };
  };
  const [svg, drawn] = useDrawnWidth(!print);
  let font = ordinary;
  // the type takes room of its own, which makes the drawing smaller: a few steps settle it
  for (let step = 0; drawn > 0 && step < 12; step++) {
    const { padLeft, padRight } = beside(font);
    const readable = (READABLE * (padLeft + L + padRight)) / (drawn * DIM);
    if (readable <= font * 1.001) break;
    font = readable;
  }
  const { dimFont, textWidth, pad, yColWidth, yRows, padLeft, padRight, grown } = beside(font);
  const ink = Math.max(1, font / 28);
  const xRows = labelRows(xs, textWidth);
  const xRowCount = Math.max(0, ...xRows) + 1;

  // Over the part, from the bottom up: the note of each groove, or of the slide's line, in as many lines as the width takes; the
  // rear edge's name, on the title's line when both fit there; the title.
  const left = leftEnd(part.role);
  const right = left === "W1" ? "W2" : "W1";
  const edgeText = (code: keyof Part["edges"]) =>
    `${edgeLabel(part.role, code)}${part.edges[code] ? ` · ${formatBand(part.edges[code])} ${t("mebel.mm")}` : ""}`;
  const long = (s: string, size: number) => s.length * size * LETTER;
  const room = L + padRight;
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
  // the dimensions up the left side: in columns at their own heights, or in one, moved apart
  const order = ys.map((_, i) => i).sort((a, b) => ys[b] - ys[a]);
  const apart = spread(order.map((i) => y(ys[i])), dimFont * 1.15);
  const dimY = ys.map((v, i) => (grown ? apart[order.indexOf(i)] : y(v)));
  const colX = (col: number) => (grown ? -dimFont * 0.9 : -dimFont * 0.5 - col * yColWidth);
  const padTop = Math.max(pad + (-pad / 3 - titleY), grown ? dimFont - Math.min(0, ...dimY) : 0);
  const padBottom = Math.max(pad + (xs.length ? xRowCount * dimFont * 1.3 : 0), grown ? Math.max(0, ...dimY) - W + dimFont : 0);
  const rowY = (row: number) => W + dimFont * 1.2 * (row + 1);
  const foot = pad + (xs.length ? xRowCount * dimFont * 1.3 : 0);

  // Bands lie along the edges, inside the finished size. They do not grow with the type (a hinge
  // cup starts 5 mm in), and the outline stays thinner than they are.
  const thick = ordinary * 0.3;
  const bands = {
    L1: [0, W - thick / 2, L, W - thick / 2], L2: [0, thick / 2, L, thick / 2],
    [left]: [thick / 2, 0, thick / 2, W], [right]: [L - thick / 2, 0, L - thick / 2, W],
  } as Record<keyof Part["edges"], [number, number, number, number]>;
  // An end's name reads up the edge inside the part, clear of the dimensions outside it and
  // of the holes near its middle on a deep part.
  const endY = W > 400 ? W * 0.3 : W / 2;
  // Grown, a name may be longer than the edge: then its band, or each word of it, takes a line of its own.
  const endName = (code: "W1" | "W2") => {
    const whole = edgeText(code);
    if (!grown) return { lines: [whole], size: edgeFont, at: endY };
    const words = whole.split(" · ");
    const sizeOf = (lines: string[]) => Math.min(edgeFont, W / (Math.max(...lines.map((l) => l.length)) * LETTER));
    const lines = [[whole], [words.slice(0, 2).join(" · "), ...words.slice(2)]].find((ls) => sizeOf(ls) >= dimFont) ?? words;
    const size = sizeOf(lines);
    const half = Math.max(...lines.map((l) => long(l, size))) / 2;
    return { lines, size, at: Math.min(Math.max(endY, half), W - half) };
  };

  return (
    <svg ref={svg} viewBox={`${-padLeft} ${-padTop} ${L + padLeft + padRight} ${W + padTop + padBottom}`} role="img"
      aria-label={`${title} — ${t("mebel.drill.holes")}`} className={`h-auto w-full ${print ? "min-h-0" : ""}`}>
      <rect x={0} y={0} width={L} height={W} fill="#fff" stroke="#111" strokeWidth={Math.min(2 * ink, thick / 2)} />
      {grooves.map((g, i) => (
        <g key={i} data-groove={g.face}>
          {/* dashed: sawn into the face turned away */}
          <rect x={0} y={g.fromBack} width={L} height={g.width} fill={g.face === "A" ? GROOVE : "none"} fillOpacity={0.35}
            stroke={GROOVE} strokeWidth={1.5 * ink} strokeDasharray={g.face === "A" ? undefined : "10 6"} />
        </g>
      ))}
      {line != null && (
        // the drawn top is L2, the lower edge of a drawer box; dashed: it is on the face turned away
        <g data-slide-line={line} stroke={SLIDE} strokeWidth={2 * ink}>
          <line x1={0} y1={line} x2={L} y2={line} strokeDasharray="14 7" />
          <line x1={L / 2} y1={0} x2={L / 2} y2={line} strokeWidth={ink} />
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
      <text data-end="L1" x={0} y={W + foot - pad * 0.3} fontSize={edgeFont} fill="#555">{edgeText("L1")}</text>
      {([[0, left], [L, right]] as const).map(([ex, code]) => {
        const { lines, size, at } = endName(code);
        const first = ex === 0 ? font * 1.15 : -font * 0.8 - (lines.length - 1) * size * 1.15;
        return (
          <text key={code} data-end={code} x={ex} y={at} fontSize={size} fill="#111" textAnchor="middle"
            transform={`rotate(-90 ${ex} ${at})`} dy={lines.length === 1 ? first : undefined}>
            {lines.length === 1 ? lines[0] : lines.map((l, i) => <tspan key={i} x={ex} y={at + first + i * size * 1.15}>{l}</tspan>)}
          </text>
        );
      })}
      {holes.map(({ h, x: hx, y: hy, edge }, i) => {
        const r = Math.max(h.diameter / 2, 4, dimFont * 0.13);
        return (
          <g key={i} data-hole={h.kind}>
            <circle cx={hx} cy={y(hy)} r={r}
              fill={edge ? "#fff" : h.face === "A" ? FACE_FILL.A : FACE_FILL.B}
              stroke={edge ? "#dc2626" : "#111"} strokeWidth={(edge ? 3 : 1) * ink} />
          </g>
        );
      })}
      {xs.map((v, i) => (
        <g key={`x${v}`}>
          <line x1={v} y1={W} x2={v} y2={rowY(xRows[i]) - dimFont} stroke="#9ca3af" strokeWidth={ink} strokeDasharray="4 3" />
          <text data-dim="x" data-at={v} data-row={xRows[i]} x={v} y={rowY(xRows[i])} fontSize={dimFont}
            textAnchor="middle" fill="#111">{formatMm(v)}</text>
        </g>
      ))}
      {ys.map((v, i) => (
        <g key={`y${v}`}>
          <line x1={0} y1={y(v)} x2={grown ? -dimFont * 0.7 : colX(yRows[i])} y2={dimY[i]} stroke="#9ca3af" strokeWidth={ink} strokeDasharray="4 3" />
          <text data-dim="y" data-at={v} data-row={grown ? 0 : yRows[i]} x={colX(yRows[i])} y={dimY[i]} dy={dimFont * 0.35} fontSize={dimFont}
            textAnchor="end" fill="#111">{formatMm(v)}</text>
        </g>
      ))}
    </svg>
  );
}
