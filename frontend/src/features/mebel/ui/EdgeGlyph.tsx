import type { Part } from "@/features/mebel/engine";
import { formatBand } from "./format";

const SIDES = ["L1", "L2", "W1", "W2"] as const;

/** "L1 2 mm · L2 — · W1 0.4 mm · W2 —": the banding of each side, in words. */
export function edgesText(edges: Part["edges"]): string {
  return SIDES.map((s) => {
    const band = formatBand(edges[s]);
    return `${s} ${band === "—" ? "—" : `${band} mm`}`;
  }).join(" · ");
}

/**
 * A part's banding as a small rectangle, lying as its drawing does: L1 along the bottom, L2 the
 * top, and at the left the end `left` names (drillLayout's `leftEnd`). A banded side is drawn
 * thick (faded for a hidden band), a bare side as a hairline.
 */
export function EdgeGlyph({ edges, left = "W1" }: { edges: Part["edges"]; left?: "W1" | "W2" }) {
  const w = 28, h = 18, p = 2;
  const atLeft = [p, p, p, h - p], atRight = [w - p, p, w - p, h - p];
  const lines = {
    L1: [p, h - p, w - p, h - p], L2: [p, p, w - p, p],
    W1: left === "W1" ? atLeft : atRight, W2: left === "W1" ? atRight : atLeft,
  };
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="shrink-0 text-ink">
      {SIDES.map((s) => {
        const side = edges[s];
        const [x1, y1, x2, y2] = lines[s];
        return (
          <line key={s} data-side={s} x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeLinecap="round"
            strokeWidth={side ? 3 : 0.75} opacity={side ? (side.band === "hidden" ? 0.5 : 1) : 0.45} />
        );
      })}
    </svg>
  );
}
