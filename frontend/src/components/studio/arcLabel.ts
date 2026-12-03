/**
 * The names under the ring menus' icons (SurfaceRadialMenu, QuarterArcMenu). They were cut to one
 * line — «Santex…», «Kir yu…», «Санте…» (phone QA 2026-12-02 W4) — so the word was guessed from
 * half of it. Now a name takes up to two lines; a word too long for the button breaks, hyphenated
 * where the browser has the page's language (`<html lang>` follows i18n). WebKit has no Uzbek
 * dictionary, so an uz name brings its own breaks (`arcLabelText`); `overflow-wrap:anywhere` is
 * only the last resort.
 */
export const ARC_LABEL = 'line-clamp-2 break-words [overflow-wrap:anywhere] hyphens-auto text-center leading-[1.1]'

/** The longest word that still fits the button's width at the base size. */
const LONG_WORD = 9

const SHY = '\u00AD'

/** Letters of a word as it is read: soft hyphens are not letters. */
function letters(word: string): number {
  return [...word.split(SHY).join('')].length
}

/** How far under its base size a name may shrink to keep its longest word on one line. */
const MAX_SHRINK = 3

let canvasCtx: CanvasRenderingContext2D | null | undefined
/** A word's width in the page's font at `px`, semibold as the labels are; null where there is no canvas. */
function measureWord(word: string, px: number): number | null {
  if (canvasCtx === undefined) {
    // jsdom has no canvas (and says so on the console): letters are counted there instead.
    const jsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)
    try { canvasCtx = jsdom ? null : document.createElement('canvas').getContext('2d') } catch { canvasCtx = null }
  }
  if (!canvasCtx) return null
  canvasCtx.font = `600 ${px}px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`
  return canvasCtx.measureText(word).width
}

/**
 * The label's font size. Given the room its button leaves (`fit.width`), the longest word is
 * measured and the size comes down in half pixels, MAX_SHRINK at most, until it sits on one line:
 * counting letters let a wide English word split with no hyphen — «Bedroo/m», «Furnitur/e» — and
 * cut «Другие комна.» (phone QA #456). Past MAX_SHRINK the word breaks, hyphenated. Without a
 * width (or a canvas): `base`, or 1.5 px less when a word has more than LONG_WORD letters.
 */
export function arcLabelPx(
  label: string,
  base: number,
  fit?: { width: number; measure?: (word: string, px: number) => number | null },
): number {
  const words = label.split(/\s+/).filter(Boolean).map((w) => w.split(SHY).join(''))
  if (fit) {
    const measure = fit.measure ?? measureWord
    for (let px = base; px >= base - MAX_SHRINK; px -= 0.5) {
      const widths = words.map((w) => measure(w, px))
      if (widths.some((w) => w === null)) break
      if (Math.max(0, ...(widths as number[])) <= fit.width) return px
      if (px - 0.5 < base - MAX_SHRINK) return base - MAX_SHRINK
    }
  }
  const longest = Math.max(0, ...words.map(letters))
  return longest > LONG_WORD ? base - 1.5 : base
}

/**
 * Whether the name takes two lines in its circle: more than one word, or one word too long for a
 * line. The icon over it is drawn smaller then — on an iPhone the second line of «Kir yuvish
 * mashinasi» was cut by the circle's edge (QA 2026-12-02).
 */
export function arcLabelWraps(label: string): boolean {
  const words = label.trim().split(/\s+/)
  return words.length > 1 || letters(words[0]) > LONG_WORD
}

/** An Uzbek letter: the digraphs sh, ch, oʻ and gʻ (any apostrophe) count as one. */
const UZ_LETTER = /[sc]h|[og][ʻ'‘’`]|./giu
const UZ_VOWEL = /^(?:[aeiou]|o[ʻ'‘’`])$/i
/** The shortest word that may not fit a line of its circle («Boshqalar» broke after 7 letters). */
const UZ_BREAK_FROM = 8

/**
 * One Uzbek word too long for a line with a soft hyphen at each syllable break, never leaving a
 * single letter alone at either end. A syllable holds one vowel; of the consonants between two vowels the last opens the
 * next syllable (Bosh-qa-lar, Yuk-lan-gan-lar), and two vowels side by side part.
 */
function hyphenateUz(word: string): string {
  if (letters(word) < UZ_BREAK_FROM) return word
  const units = word.match(UZ_LETTER) ?? []
  const vowels = units.flatMap((u, i) => (UZ_VOWEL.test(u) ? [i] : []))
  const breaks: number[] = []
  for (let k = 1; k < vowels.length; k++) {
    const at = vowels[k] - vowels[k - 1] === 1 ? vowels[k] : vowels[k] - 1
    if (at >= 2 && units.length - at >= 2) breaks.push(at)
  }
  return units.map((u, i) => (breaks.includes(i) ? SHY + u : u)).join('')
}

/**
 * The name as the ring shows it. In Uzbek each word carries soft hyphens at its syllable breaks, so
 * a word too long for its circle breaks there, with a hyphen — WebKit had cut it anywhere and drawn
 * none: «Boshqal / ar», «Yuklanga / nlar» (phone QA #440 K1). Other languages are left to the
 * browser's own dictionary.
 */
export function arcLabelText(label: string, lang: string | undefined): string {
  if (!lang?.toLowerCase().startsWith('uz')) return label
  return label.split(/(\s+)/).map((w) => (/\s/.test(w) ? w : hyphenateUz(w))).join('')
}
