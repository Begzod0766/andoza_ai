/**
 * The names under the ring menus' icons (SurfaceRadialMenu). They were cut to one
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

/** The icon over a name: its usual size, and the size it steps down to over a name of two lines. */
const ICON_PX = 20
const ICON_PX_WRAPPED = 14
/** The flex gap between icon and name (gap-0.5) and the name's line height (leading-[1.1]). */
const ICON_GAP = 2
const LINE_HEIGHT = 1.1
/** Kept clear of the circle's edge on each side of a line. */
const EDGE_PAD = 1
/** The part of the lowest line's box under its letters' baseline (descender room, the leading), per px of
 *  font: a name's lowercase letters stop at the baseline, so the chord is taken there. */
const UNDER_BASELINE = 0.2

export interface ArcLabelFit {
  /** The name's font size, px. */
  px: number
  /** The icon's size over it, px. */
  iconPx: number
  /** The widest a line of the name may be (its max-width), px: the circle's chord at the name's lowest line. */
  width: number
}

/** How many lines `words` take, broken at spaces as the browser does, at `px` in `width`; null without a measure. */
function linesAt(words: string[], px: number, width: number, measure: (word: string, px: number) => number | null): number | null {
  let lines = 0
  let line = ''
  for (const w of words) {
    const ww = measure(w, px)
    if (ww === null) return null
    if (ww > width) return Infinity   // a word wider than the line breaks inside itself
    const joined = line ? `${line} ${w}` : w
    const jw = measure(joined, px)
    if (jw === null) return null
    if (line && jw > width) { lines++; line = w } else line = joined
  }
  return lines + (line ? 1 : 0)
}

/**
 * A ring button's name, sized to sit inside its circle (phone QA 2026-12-21 F1). The name had the
 * button's whole width (LABEL_W) to wrap in, but its second line sits low in the circle, where the
 * chord is far shorter: «Sochiq quritgich» and «Kir yuvish mashinasi» lost the ends of «quritgich»
 * and «mashinasi» to the circle's edge. Here the name's lines get the chord at the lowest of them
 * as their width, the icon steps down to 14 px over a name of two lines, and the font comes down in
 * half pixels (MAX_SHRINK at most) until the name wraps into its lines in that width.
 */
export function arcLabelFit(
  label: string,
  { btn, base, measure = measureWord }: { btn: number; base: number; measure?: (word: string, px: number) => number | null },
): ArcLabelFit {
  const words = label.split(/\s+/).filter(Boolean).map((w) => w.split(SHY).join(''))
  const r = btn / 2
  const widthAt = (px: number, lines: number, iconPx: number) => {
    const half = (iconPx + ICON_GAP + lines * LINE_HEIGHT * px) / 2 - UNDER_BASELINE * px
    return Math.floor(2 * Math.sqrt(Math.max(0, r * r - half * half)) - 2 * EDGE_PAD)
  }
  // A name of one word tries one line under the full-size icon first, shrinking no more than 1.5 px; then
  // one line under the smaller icon («Santexnika»); only past that does it break, at a syllable, onto two.
  const layouts = words.length > 1
    ? [{ lines: 2, iconPx: ICON_PX_WRAPPED, min: base - MAX_SHRINK }]
    : [
        { lines: 1, iconPx: ICON_PX, min: base - 1.5 },
        { lines: 1, iconPx: ICON_PX_WRAPPED, min: base - MAX_SHRINK },
        { lines: 2, iconPx: ICON_PX_WRAPPED, min: base - MAX_SHRINK },
      ]
  let last: ArcLabelFit | null = null
  for (const { lines, iconPx, min } of layouts) {
    for (let px = base; px >= min; px -= 0.5) {
      const width = widthAt(px, lines, iconPx)
      last = { px, iconPx, width }
      const n = linesAt(words, px, width, measure)
      // No canvas (jsdom): the letter count decides the size, in the width the circle leaves.
      if (n === null) return { px: arcLabelPx(label, base), iconPx: layouts[0].iconPx, width: widthAt(base, layouts[0].lines, layouts[0].iconPx) }
      if (n <= lines) return last
    }
  }
  // Nothing fits whole: the smallest two-line size, its longest word broken at a syllable.
  return last!
}
