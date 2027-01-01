import type { Part } from "@/features/mebel/engine";
import type { AppTheme } from "@/store/themeStore";

/** The 3D view's lens, degrees; the picture for the PDF is taken with the same one. */
export const FOV = 40;
/** What stands around the boxes: two lights and a floor of 6 m by half metres. */
export const LIGHT = { ambient: 0.7, sun: 0.9, sunAt: [2, 4, 3] as [number, number, number] };
export const FLOOR = { size: 6, squares: 12 };

/**
 * The scene's backdrop and grid for the app theme. The backdrop is painted behind a transparent
 * canvas: the picture on paper is the day's, without it.
 */
export function sceneColors(theme: AppTheme): { background: string; grid: [string, string] } {
  return theme === "night"
    ? { background: "#1b1a2b", grid: ["#3d3c4e", "#2f2e3f"] }
    : { background: "#ffffff", grid: ["#d4d4d4", "#e5e5e5"] };
}

export const COLORS = { board: "#d9c3a0", back: "#f2efe9", facade: "#b9a07a", selected: "#3b82f6" } as const;

export interface MeshSpec {
  id: string
  /** metres */
  position: [number, number, number]
  size: [number, number, number]
  color: string
}

/**
 * The engine's parts as boxes, mm → m. The 3D view draws exactly what the cut
 * list lists: it never works a size out for itself. `center` moves the row so
 * it stands around the origin, where the camera looks. A free part has no place
 * in the room: it is not drawn and moves nothing.
 */
export function meshSpecs(
  parts: Part[],
  selectedPartId: string | null,
  /** `wallLift`: how high (mm) a cabinet hangs — a wall cabinet above the worktop. */
  opts: { center?: boolean; wallLift?: (cabinetId: string) => number } = {},
): MeshSpec[] {
  const lift = opts.wallLift ?? (() => 0);
  const placed = parts.filter(({ placement: p }) => p.sx > 0 && p.sy > 0 && p.sz > 0);
  const middle = (at: "x" | "z", size: "sx" | "sz") => {
    if (!opts.center || placed.length === 0) return 0;
    const lo = Math.min(...placed.map((p) => p.placement[at] - p.placement[size] / 2));
    const hi = Math.max(...placed.map((p) => p.placement[at] + p.placement[size] / 2));
    return (lo + hi) / 2;
  };
  const cx = middle("x", "sx");
  const cz = middle("z", "sz");
  return placed.map((p) => ({
    id: p.id,
    position: [(p.placement.x - cx) / 1000, (p.placement.y + lift(p.cabinetId)) / 1000, (p.placement.z - cz) / 1000],
    size: [p.placement.sx / 1000, p.placement.sy / 1000, p.placement.sz / 1000],
    color: p.id === selectedPartId ? COLORS.selected : COLORS[p.material],
  }));
}

type Vec = [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The camera stands to the front-right and a little above: the way back to it, and its own right and up. */
const BACK = ((v: Vec) => v.map((x) => x / Math.hypot(...v)) as Vec)([0.45, 0.3, 1]);
const RIGHT = ((l: number): Vec => [BACK[2] / l, 0, -BACK[0] / l])(Math.hypot(BACK[0], BACK[2]));
const UP: Vec = [BACK[1] * RIGHT[2], BACK[2] * RIGHT[0] - BACK[0] * RIGHT[2], -BACK[1] * RIGHT[0]];
/** Room left round the boxes, and the nearest the camera comes to the middle, m. */
const MARGIN = 1.05;
const NEAREST = 1.15;

/**
 * Where the camera stands to see every box: it looks at the middle of the whole set (tall and wall
 * cabinets included), far enough back for each corner to be inside the view: a corner that comes
 * towards the camera looks bigger, so it needs that much more.
 */
export function fitCamera(specs: MeshSpec[], fovDeg: number, aspect: number): { position: Vec; target: Vec } {
  if (specs.length === 0) return { position: [1.2, 1.2, 2.4], target: [0, 0.36, 0] };
  const lo = [0, 1, 2].map((i) => Math.min(...specs.map((s) => s.position[i] - s.size[i] / 2)));
  const hi = [0, 1, 2].map((i) => Math.max(...specs.map((s) => s.position[i] + s.size[i] / 2)));
  const target: Vec = [(lo[0] + hi[0]) / 2, (Math.min(lo[1], 0) + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const vt = Math.tan((fovDeg * Math.PI) / 360);
  let dist = NEAREST;
  for (const { position: p, size: s } of specs) {
    for (let corner = 0; corner < 8; corner++) {
      const o = [0, 1, 2].map((i) => p[i] + (corner & (1 << i) ? s[i] : -s[i]) / 2 - target[i]) as Vec;
      dist = Math.max(dist, dot(o, BACK) + MARGIN * Math.max(Math.abs(dot(o, UP)) / vt, Math.abs(dot(o, RIGHT)) / (vt * aspect)));
    }
  }
  return { position: target.map((v, i) => v + BACK[i] * dist) as Vec, target };
}
