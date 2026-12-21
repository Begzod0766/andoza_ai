/**
 * The one sample room the whole landing talks about, and its one price list.
 *
 * Every amount on the page (the hero card, the scroll story's estimate, the
 * phone's estimate screen) is a sum of rows from here, and each total says what
 * it covers (`SCOPE_*` below map to `landing.sample.scope.*`), so the same room
 * never shows two unexplained totals (landing review 2026-12-21, item 04).
 *
 * The room is the L-shaped bedroom of the scroll story: 14.2 m² floor, walls
 * 2.8 m high, one door and one window. Quantities are what to buy, with the
 * usual 10% spare already in them.
 */

/** Wallpapers of the story's picker, in its order; `price` is per roll. */
export const WALLPAPERS = [
  { key: "w0", price: 189000 },
  { key: "w1", price: 215000 },
  { key: "w2", price: 245000 },
  { key: "w3", price: 268000 },
  { key: "w4", price: 175000 },
  { key: "w5", price: 298000 },
] as const;

/** The wallpaper the sample room starts with (Romb). */
export const DEFAULT_WALLPAPER = 1;

export const PRICES = {
  laminatePerSqm: 145000,
  skirtingPerPiece: 68000,
} as const;

export const SAMPLE = {
  /** Floor area of the room, m². */
  area: 14.2,
  wallpaperRolls: 9,
  /** Laminate to buy, m² (area + 10%, rounded up). */
  laminateSqm: 16,
  /** Skirting boards, 2.5 m each. */
  skirtingPieces: 7,
  /** Fitter's work for walls and floor. */
  labour: 1061000,
  /** The five pieces of furniture in the room, together. */
  furniture: 1510000,
  furniturePieces: 5,
} as const;

export const wallpaperCost = (index: number) => SAMPLE.wallpaperRolls * WALLPAPERS[index].price;
export const laminateCost = () => SAMPLE.laminateSqm * PRICES.laminatePerSqm;
export const skirtingCost = () => SAMPLE.skirtingPieces * PRICES.skirtingPerPiece;

/** «Oboy va pol»: wallpaper + laminate. */
export const wallsAndFloorTotal = (wp = DEFAULT_WALLPAPER) => wallpaperCost(wp) + laminateCost();
/** «Materiallar + usta haqi»: wallpaper, laminate, skirting and the fitter. */
export const materialsAndLabourTotal = (wp = DEFAULT_WALLPAPER) =>
  wallpaperCost(wp) + laminateCost() + skirtingCost() + SAMPLE.labour;
/** «Oboy, pol va mebel». */
export const withFurnitureTotal = (wp = DEFAULT_WALLPAPER) => wallsAndFloorTotal(wp) + SAMPLE.furniture;

/** 1935000 → "1 935 000". */
export const fmtSum = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
