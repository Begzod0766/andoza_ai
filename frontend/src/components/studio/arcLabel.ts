/**
 * The names under the ring menus' icons (SurfaceRadialMenu, QuarterArcMenu). They were cut to one
 * line — «Santex…», «Kir yu…», «Санте…» (phone QA 2026-12-02 W4) — so the word was guessed from
 * half of it. Now a name takes up to two lines; a word too long for the button breaks, hyphenated
 * where the browser has the page's language (`<html lang>` follows i18n), anywhere otherwise.
 */
export const ARC_LABEL = 'line-clamp-2 break-words [overflow-wrap:anywhere] hyphens-auto text-center leading-[1.1]'

/** The longest word that still fits the button's width at the base size. */
const LONG_WORD = 9

/** The label's font size: `base`, or 1.5 px less when one of its words is too long to sit on a line. */
export function arcLabelPx(label: string, base: number): number {
  const longest = Math.max(0, ...label.split(/\s+/).map((w) => [...w].length))
  return longest > LONG_WORD ? base - 1.5 : base
}

/**
 * Whether the name takes two lines in its circle: more than one word, or one word too long for a
 * line. The icon over it is drawn smaller then — on an iPhone the second line of «Kir yuvish
 * mashinasi» was cut by the circle's edge (QA 2026-12-02).
 */
export function arcLabelWraps(label: string): boolean {
  const words = label.trim().split(/\s+/)
  return words.length > 1 || [...words[0]].length > LONG_WORD
}
