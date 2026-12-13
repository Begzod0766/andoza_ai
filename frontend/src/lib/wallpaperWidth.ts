/**
 * A roll of wallpaper is almost always 53 or 106 cm wide. The seller form offers those two
 * and an "other" field; nothing is filled in for the seller (2026-12-13: eight shop papers
 * said 100 cm, a round number nobody measured, and the Studio drew them a fifth too big).
 */
export const STANDARD_ROLL_WIDTHS_CM = [53, 106] as const

export function isStandardRollWidth(widthCm: number | null | undefined): boolean {
  return widthCm != null && (STANDARD_ROLL_WIDTHS_CM as readonly number[]).includes(Number(widthCm))
}

/** No width, or one that is not a usual roll width: the shop is asked to check it. */
export function widthNeedsCheck(widthCm: number | null | undefined): boolean {
  return !isStandardRollWidth(widthCm)
}
