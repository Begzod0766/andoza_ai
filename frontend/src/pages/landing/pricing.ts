/**
 * The landing's one price list and its estimate formulas (technical note, section 5).
 *
 * Two sample rooms, each with its own sum:
 * - the hero room: a plain box (default 4.20 × 3.40 × 2.80 m) with one wall colour and one floor;
 *   the visitor can type their own dimensions in the estimate sheet;
 * - the studio room of the scroll demo: an L-shaped bedroom with a wallpaper, oak laminate,
 *   skirting and the fitter's work.
 *
 * Every amount on the page (the hero card, the sheet, the three-step film's last frame, the studio's
 * steps 04 and 07) comes from here, so a price changed in one place changes everywhere. The prices
 * are examples, not a shop offer.
 */

export type HeroWall = { key: "ocean" | "sage" | "clay" | "sand"; price: number; color: string };
export type HeroFloor = { key: "oak" | "walnut" | "ash"; price: number; color: string };

/** Wall colours of the hero room; `price` is per roll. */
export const HERO_WALLS: readonly HeroWall[] = [
  { key: "ocean", price: 215000, color: "#3969c8" },
  { key: "sage", price: 232000, color: "#7d9d88" },
  { key: "clay", price: 268000, color: "#cb8066" },
  { key: "sand", price: 198000, color: "#d5bd9a" },
];

/** Floors of the hero room; `price` is per m². */
export const HERO_FLOORS: readonly HeroFloor[] = [
  { key: "oak", price: 145000, color: "#c89563" },
  { key: "walnut", price: 184000, color: "#7e4e32" },
  { key: "ash", price: 162000, color: "#cdc2af" },
];

/** The hero room's own size, m. */
export const HERO_ROOM = { length: 4.2, width: 3.4, height: 2.8 } as const;

/** A wallpaper roll: 0.60 m wide, 10.05 m long. */
const ROLL_WIDTH = 0.6;
const ROLL_LENGTH = 10.05;
/** Spare floor bought on top of the area. */
const FLOOR_SPARE = 1.1;
/** Guards against 15.000000001 rounding up to 16. */
const EPS = 1e-7;

export type HeroEstimate = { rolls: number; floorSqm: number; wallCost: number; floorCost: number; total: number };

/**
 * Whole drops around the perimeter, whole drops per roll, the floor area plus 10% rounded up to a full m².
 * Openings, pattern matching, skirting, furniture and labour are not counted.
 */
export function heroEstimate(
  wall: number,
  floor: number,
  length: number = HERO_ROOM.length,
  width: number = HERO_ROOM.width,
  height: number = HERO_ROOM.height,
): HeroEstimate {
  const drops = Math.ceil((2 * length + 2 * width) / ROLL_WIDTH - EPS);
  const dropsPerRoll = Math.floor(ROLL_LENGTH / height);
  const rolls = Math.ceil(drops / dropsPerRoll);
  const floorSqm = Math.ceil(length * width * FLOOR_SPARE - EPS);
  const wallCost = rolls * HERO_WALLS[wall].price;
  const floorCost = floorSqm * HERO_FLOORS[floor].price;
  return { rolls, floorSqm, wallCost, floorCost, total: wallCost + floorCost };
}

/** Limits of the sheet's inputs, m. */
export const SIDE_RANGE = [1, 30] as const;
export const HEIGHT_RANGE = [2, 5] as const;

export type StudioPattern = "stripes" | "diamond" | "floral" | "tropical" | "concrete" | "panel";

/** Wallpapers of the studio's step 04, in its order; `price` is per roll. */
export const STUDIO_WALLPAPERS: readonly { key: StudioPattern; price: number }[] = [
  { key: "stripes", price: 189000 },
  { key: "diamond", price: 215000 },
  { key: "floral", price: 245000 },
  { key: "tropical", price: 268000 },
  { key: "concrete", price: 175000 },
  { key: "panel", price: 298000 },
];

/** The wallpaper the studio settles on after its demo (Romb). */
export const STUDIO_DEFAULT_WALLPAPER = 1;

export const STUDIO_PRICES = {
  laminatePerSqm: 145000,
  /** One 2.5 m skirting board. */
  skirtingPerPiece: 68000,
  /** The fitter's work for the 14.2 m² sample room; scales with the area. */
  labourBase: 1061000,
  labourBaseArea: 14.2,
} as const;

/** The L-shaped studio room: the corner notch taken out of the rectangle, m. */
export const STUDIO_NOTCH = { width: 1.1, depth: 1.2 } as const;

export type StudioStats = {
  area: number;
  rolls: number;
  meters: number;
  skirting: number;
  wc: number;
  fc: number;
  sc: number;
  labor: number;
  total: number;
};

/**
 * The studio room's estimate for width W, depth D and height H (m): wallpaper rolls from the wall
 * area less 3.8 m² of openings at 4.62 m² a roll, laminate for the area plus 10%, 2.5 m skirting
 * boards around the perimeter, and labour in proportion to the area.
 */
export function studioStats(W: number, D: number, H: number, wallpaper: number): StudioStats {
  const area = +(W * D - STUDIO_NOTCH.width * STUDIO_NOTCH.depth).toFixed(1);
  const per = (W + D) * 2;
  const rolls = Math.ceil((per * H - 3.8) / 4.62 - 1e-6);
  const meters = Math.ceil(area * FLOOR_SPARE - 1e-6);
  const skirting = Math.ceil(per / 2.5 - 1e-6);
  const wc = STUDIO_WALLPAPERS[wallpaper].price * rolls;
  const fc = STUDIO_PRICES.laminatePerSqm * meters;
  const sc = skirting * STUDIO_PRICES.skirtingPerPiece;
  const labor = Math.round((STUDIO_PRICES.labourBase * area) / STUDIO_PRICES.labourBaseArea / 1000) * 1000;
  return { area, rolls, meters, skirting, wc, fc, sc, labor, total: wc + fc + sc + labor };
}

/** 1935000 → "1 935 000". */
export const fmtSum = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
