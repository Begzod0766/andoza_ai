import type { Part, PartRole } from "@/features/mebel/engine";

const FRONTS: PartRole[] = ["door", "drawer_front", "drawer_front_vertical"];
export const isFront = (role: PartRole) => FRONTS.includes(role);

/** How wide a letter is taken to be, of its type size: a little over what the page's font needs. */
const LETTER = 0.62;
/** From the outline to the ids beside it, and the room one id needs in their column, of the type size. */
const GAP = 1.6;
const LINE = 1.25;
/** The type on a narrow phone's drawing, and on paper where two views share the page's width and height. */
const PHONE = { type: 11, width: 286 };
const PAPER = { type: 3.2, width: 134, height: 166 };

export interface Box { id: string; role: PartRole; x: number; y: number; w: number; h: number }
/** An id, in the middle of its part or beside the cabinet with a line to a dot on the part. */
export interface Tag { id: string; x: number; y: number; anchor: "start" | "middle" | "end"; line?: [number, number][] }
export interface AssemblyView { view: "front" | "side"; boxes: Box[]; tags: Tag[]; viewBox: [number, number, number, number] }

/** Where an id is written: in the front view or the side one, and on which side of it. */
type Place = { view: "front" | "side"; at: "left" | "right" | "inside" };

function placeOf(p: Part, mid: { x: number; z: number }): Place {
  const back = p.placement.z < mid.z;
  const left = p.placement.x < mid.x;
  switch (p.role) {
    case "side_left": return { view: "front", at: "left" };
    case "side_right": return { view: "front", at: "right" };
    case "drawer_side": return { view: "front", at: left ? "left" : "right" };
    case "door": case "drawer_front": case "drawer_front_vertical": return { view: "front", at: "inside" };
    case "back": case "rail_back": return { view: "side", at: "left" };
    case "drawer_end": return { view: "side", at: back ? "left" : "right" };
    default: return { view: "side", at: "right" };
  }
}

/** Places on a line for labels that want to be at `at` (in order) and need `gap` each: moved as little as can be. */
export function spread(at: number[], gap: number): number[] {
  const blocks: { sum: number; n: number }[] = [];
  for (const a of at) {
    let last = { sum: a, n: 1 };
    for (let before = blocks[blocks.length - 1]; before && before.sum / before.n + before.n * gap > last.sum / last.n; before = blocks[blocks.length - 1]) {
      blocks.pop();
      last = { sum: before.sum + last.sum - last.n * before.n * gap, n: before.n + last.n };
    }
    blocks.push(last);
  }
  return blocks.flatMap((b) => Array.from({ length: b.n }, (_, i) => b.sum / b.n + i * gap));
}

/** The middle of the widest stretch of [lo, hi] that none of `taken` is in. */
function freest(lo: number, hi: number, taken: number[]): number {
  const ends = [lo, ...taken.filter((t) => t > lo && t < hi).sort((a, b) => a - b), hi];
  let best = 0;
  for (let i = 1; i < ends.length - 1; i++) if (ends[i + 1] - ends[i] > ends[best + 1] - ends[best]) best = i;
  return (ends[best] + ends[best + 1]) / 2;
}

/**
 * A cabinet from the front and from its left side, mm, and where each part's id goes: once, in the
 * view where the part can be told from the others. A door or a drawer front holds its own; a thin
 * part has it beside the cabinet, with a line. The side view is drawn without the side (and the
 * drawer sides) turned to us, which would cover everything else. Both views are of one scale.
 */
export function assemblyViews(parts: Part[], print = false): { font: number; views: AssemblyView[] } {
  const span = (axis: "x" | "z", size: "sx" | "sz") => {
    const lo = Math.min(...parts.map((p) => p.placement[axis] - p.placement[size] / 2));
    return { lo, size: Math.max(...parts.map((p) => p.placement[axis] + p.placement[size] / 2)) - lo };
  };
  const across = { front: span("x", "sx"), side: span("z", "sz") };
  const H = Math.max(...parts.map((p) => p.placement.y + p.placement.sy / 2));
  const mid = { x: across.front.lo + across.front.size / 2, z: across.side.lo + across.side.size / 2 };
  const nearUs = (p: Part) => p.role === "side_left" || (p.role === "drawer_side" && p.placement.x < mid.x);

  const widest = Math.max(across.front.size, across.side.size);
  // the column of ids: the gap the lines cross, the longest id, a little air
  const column = GAP + LETTER * Math.max(...parts.map((p) => p.id.length)) + 0.3;
  const typeFor = (share: number) => (share * widest) / (1 - 2 * column * share);
  const font = print
    ? Math.max(typeFor(PAPER.type / PAPER.width), (PAPER.type / PAPER.height) * H * 1.05)
    : typeFor(PHONE.type / PHONE.width);

  const draw = (view: "front" | "side") => {
    const [axis, size] = view === "front" ? (["x", "sx"] as const) : (["z", "sz"] as const);
    const shown = view === "front"
      ? [...parts].sort((a, b) => a.placement.z - b.placement.z)
      : parts.filter((p) => !nearUs(p)).sort((a, b) => b.placement.x - a.placement.x);
    const { lo, size: W } = across[view];
    const boxes = shown.map(({ id, role, placement: p }): Box => ({
      id, role, x: p[axis] - p[size] / 2 - lo, y: H - p.y - p.sy / 2, w: p[size], h: p.sy,
    }));
    const boxOf = new Map(boxes.map((b) => [b.id, b]));
    const tags: Tag[] = [];
    const beside = { left: [] as Box[], right: [] as Box[] };
    for (const p of parts) {
      const place = placeOf(p, mid);
      if (place.view !== view) continue;
      const b = boxOf.get(p.id)!;
      if (place.at !== "inside") beside[place.at].push(b);
      else if (p.id.length * LETTER * font <= b.w * 0.95 && b.h >= 1.4 * font) tags.push({ id: p.id, x: b.x + b.w / 2, y: b.y + b.h / 2, anchor: "middle" });
      else beside[b.x + b.w / 2 <= W / 2 ? "left" : "right"].push(b);
    }
    for (const at of ["left", "right"] as const) {
      // a part as tall as the view can be pointed at anywhere: where the others leave room
      const upright = (b: Box) => b.h > H / 2;
      const points: { box: Box; y: number }[] = beside[at].filter((b) => !upright(b)).map((box) => ({ box, y: box.y + box.h / 2 }));
      for (const box of beside[at].filter(upright)) points.push({ box, y: freest(box.y, box.y + box.h, points.map((p) => p.y)) });
      points.sort((a, b) => a.y - b.y);
      const rows = spread(points.map((p) => p.y), LINE * font);
      const edge = at === "left" ? 0 : W;
      const out = at === "left" ? -1 : 1;
      points.forEach(({ box, y }, i) => {
        const into = Math.min(box.w / 2, 0.6 * font);
        const x = edge + out * GAP * font;
        tags.push({
          id: box.id, x, y: rows[i], anchor: at === "left" ? "end" : "start",
          // slanted only between the ids and the outline, then level: no two lines cross
          line: [[x - out * 0.25 * font, rows[i]], [edge + out * 0.3 * font, y], [at === "left" ? box.x + into : box.x + box.w - into, y]],
        });
      });
    }
    return { view, boxes, tags, W };
  };

  const views = [draw("front"), draw("side")];
  const ys = views.flatMap((v) => v.tags.map((t) => t.y));
  const top = Math.min(0, ...ys.map((y) => y - font * 0.7)) - font * 0.3;
  const bottom = Math.max(H, ...ys.map((y) => y + font * 0.7)) + font * 0.3;
  const wide = widest + 2 * column * font;
  return { font, views: views.map(({ W, ...v }) => ({ ...v, viewBox: [(W - wide) / 2, top, wide, bottom - top] })) };
}
