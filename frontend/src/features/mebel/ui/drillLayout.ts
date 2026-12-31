import { startEnd } from "@/features/mebel/engine";
import type { Hole, Part, PartRole } from "@/features/mebel/engine";

/** The left side is drawn as seen from inside the cabinet (its face A): its bottom
 *  end is then on the right. Every other part reads left to right from u = 0. */
const isMirrored = (role: PartRole) => role === "side_left";

/** The end edge at the left of the drawing; L1 is always along its bottom. */
export function leftEnd(role: PartRole): "W1" | "W2" {
  const start = startEnd(role);
  if (!isMirrored(role)) return start;
  return start === "W1" ? "W2" : "W1";
}

/** Where a hole is on the drawing, mm: `x` from the drawn left edge, `y` from the
 *  drawn bottom edge (L1). A hole in an end edge sits on that edge, `y` along it. */
export function holeAt(part: Part, h: Hole): { x: number; y: number; edge: boolean } {
  const L = part.finished.length;
  const edge = h.face === "W1" || h.face === "W2";
  if (edge) return { x: h.face === leftEnd(part.role) ? 0 : L, y: h.u, edge };
  return { x: isMirrored(part.role) ? L - h.u : h.u, y: h.v, edge };
}

/**
 * Rows for dimension labels so none overlaps: each value goes in the first row
 * whose last label is at least `gap(value)` away. Values in, rows out, same order.
 */
export function labelRows(values: number[], gap: (v: number) => number): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const last: number[] = [];
  const rows = new Array<number>(values.length);
  for (const [v, i] of order) {
    let row = last.findIndex((p) => v - p >= gap(v));
    if (row === -1) row = last.length;
    last[row] = v;
    rows[i] = row;
  }
  return rows;
}
