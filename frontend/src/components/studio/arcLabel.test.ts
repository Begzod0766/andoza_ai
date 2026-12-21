/**
 * W4 (phone QA 2026-12-02): the rings' names were cut to «Santex…», «Kir yu…», «Санте…». They wrap
 * onto two lines now, a word too long for the button breaks (hyphenated where the browser knows the
 * language), and such a word gets a slightly smaller face.
 */
import { describe, expect, it } from 'vitest'
import { ARC_LABEL, arcLabelPx, arcLabelText, arcLabelWraps, arcLabelFit } from './arcLabel'

describe('arc labels', () => {
  it('keeps the face for short words, steps it down for a long one', () => {
    expect(arcLabelPx('Rang', 11)).toBe(11)
    expect(arcLabelPx('Kir yuvish mashinasi', 11)).toBe(11)
    expect(arcLabelPx('Santexnika', 11)).toBe(9.5)
    expect(arcLabelPx('Сантехприборы', 8)).toBe(6.5)
  })

  it('wraps onto two lines instead of cutting the name', () => {
    expect(ARC_LABEL).toContain('line-clamp-2')
    expect(ARC_LABEL).toContain('hyphens-auto')
    expect(ARC_LABEL).not.toContain('truncate')
  })

  it('says when a name will take two lines, so the icon above it can make room', () => {
    expect(arcLabelWraps('Boyler')).toBe(false)
    expect(arcLabelWraps('Kir yuvish mashinasi')).toBe(true)
    expect(arcLabelWraps('Сантехприборы')).toBe(true)
  })
})

/**
 * K1 (phone QA #440, 2026-12-02): WebKit has no Uzbek hyphenation dictionary, so `hyphens-auto`
 * did nothing in uz and a long word was cut anywhere, with no hyphen: «Boshqal / ar», «Yuklanga /
 * nlar». An uz name now carries soft hyphens at its syllable breaks; the browser breaks there and
 * draws the hyphen. ru and en keep the browser's own dictionary.
 */
describe('arcLabelText', () => {
  const SHY = '­'
  const show = (s: string) => s.split(SHY).join('-')

  it('marks uz syllable breaks with soft hyphens', () => {
    expect(show(arcLabelText('Boshqalar', 'uz'))).toBe('Bosh-qa-lar')
    expect(show(arcLabelText('Yuklanganlar', 'uz'))).toBe('Yuk-lan-gan-lar')
    expect(show(arcLabelText('Santexnika', 'uz'))).toBe('San-tex-ni-ka')
    expect(show(arcLabelText('Elektr', 'uz'))).toBe('Elektr')
    expect(show(arcLabelText('Mashinasi', 'uz'))).toBe('Ma-shi-na-si')
  })

  it("keeps uz digraphs (sh, ch, oʻ, gʻ) whole", () => {
    expect(show(arcLabelText('Choyshablar', 'uz'))).toBe('Choy-shab-lar')
    expect(show(arcLabelText("Oʻrindiqlar", 'uz'))).toBe("Oʻrin-diq-lar")
    expect(show(arcLabelText("Yog'ochlar", 'uz'))).toBe("Yo-g'och-lar")
  })

  it('leaves words that fit a line, and other languages, alone; takes the words of a name one by one', () => {
    expect(arcLabelText('Rang', 'uz')).toBe('Rang')
    expect(arcLabelText('Plintus', 'uz')).toBe('Plintus')
    expect(arcLabelText('Pol paneli', 'uz')).toBe('Pol paneli')
    expect(show(arcLabelText('Kir yuvish mashinasi', 'uz'))).toBe('Kir yuvish ma-shi-na-si')
    expect(arcLabelText('Загруженные', 'ru')).toBe('Загруженные')
    expect(arcLabelText('Furniture', 'en')).toBe('Furniture')
    expect(arcLabelText('Boshqalar', 'uz-Latn')).toContain(SHY)
  })

  it('never leaves one letter alone on a line', () => {
    expect(show(arcLabelText('Oynalarim', 'uz'))).toBe('Oy-na-la-rim')
    expect(show(arcLabelText('Eshiklar', 'uz'))).toBe('Eshik-lar')
  })

  it('counts a word without its soft hyphens when sizing it', () => {
    expect(arcLabelPx(arcLabelText('Boshqalar', 'uz'), 11)).toBe(arcLabelPx('Boshqalar', 11))
    expect(arcLabelWraps(arcLabelText('Boshqalar', 'uz'))).toBe(false)
  })
})

// Phone QA #456 (prod): English ring names broke mid-word with no hyphen — «Bedroo/m», «Furnitur/e»,
// «Plumbin/g» — and «Другие комнаты» was cut to «Другие комна.». Counting letters missed it (a 7-letter
// «Bedroom» is wider than a 7-letter «Yotoqxo»); with the button's width the size is read off the
// word's measured width, so a word that can fit is shrunk until it does instead of being split.
describe('arcLabelPx with the button width', () => {
  // A stand-in for the canvas: every letter 0.6 em, «m»/«w»/«ш» 0.9 em.
  const measure = (word: string, px: number) =>
    [...word].reduce((w, c) => w + (/[mwш]/i.test(c) ? 0.9 : 0.6), 0) * px

  it('keeps the base size when the longest word fits', () => {
    expect(arcLabelPx('Rang', 11, { width: 48, measure })).toBe(11)
  })

  it('shrinks just enough for the longest word: «Bedroom» stays whole', () => {
    const px = arcLabelPx('Bedroom', 11, { width: 48, measure })
    expect(px).toBeLessThan(11)
    expect(measure('Bedroom', px)).toBeLessThanOrEqual(48)
    expect(measure('Bedroom', px + 0.5)).toBeGreaterThan(48)
  })

  it('measures each word of a two-line name: «Другие комнаты»', () => {
    const px = arcLabelPx('Другие комнаты', 11, { width: 48, measure })
    expect(measure('комнаты', px)).toBeLessThanOrEqual(48)
  })

  it('goes no smaller than 3 px under the base; past that the word breaks, hyphenated', () => {
    expect(arcLabelPx('Kirpichdevorbezagi', 11, { width: 48, measure })).toBe(8)
  })

  it('soft hyphens are not measured', () => {
    expect(arcLabelPx('Bed­room', 11, { width: 48, measure })).toBe(arcLabelPx('Bedroom', 11, { width: 48, measure }))
  })

  it('without a measure (no canvas) it falls back to counting letters', () => {
    expect(arcLabelPx('Santexnika', 11, { width: 48, measure: () => null })).toBe(9.5)
  })
})

describe('arcLabelFit: a ring name inside its circle (phone QA 2026-12-21 F1)', () => {
  // Manrope semibold as measured in Chromium (2026-12-21): «quritgich» 49.3 px and «mashinasi» 55 px at 11 px.
  const PER_PX: Record<string, number> = { quritgich: 49.3 / 11, mashinasi: 55 / 11, Santexnika: 60 / 11, Boshqalar: 55 / 11, Rang: 2.6, Sochiq: 37.5 / 11, Kir: 1.6, yuvish: 3.3 }
  const measure = (text: string, px: number) =>
    text.split(' ').reduce((sum, w) => sum + (PER_PX[w] ?? w.length * 0.55) * px, 0) + (text.split(' ').length - 1) * 0.28 * px
  const fit = (label: string) => arcLabelFit(label, { btn: 56, base: 11, measure })
  /** The circle's chord, px, at `y` px from its centre. */
  const chord = (y: number) => 2 * Math.sqrt(28 * 28 - y * y)

  it('«Sochiq quritgich»: each word fits the width the lower line has in the circle', () => {
    const f = fit('Sochiq quritgich')
    expect(f.iconPx).toBe(14)
    expect(measure('quritgich', f.px)).toBeLessThanOrEqual(f.width)
    // The lower line's baseline is inside the circle that wide.
    const lowest = (14 + 2 + 2 * 1.1 * f.px) / 2 - 0.2 * f.px
    expect(f.width).toBeLessThanOrEqual(chord(lowest))
    // The old width, the button's less its padding, was wider than the circle there: the cut.
    expect(56 - 8).toBeGreaterThan(chord(lowest))
  })

  it('«Kir yuvish mashinasi» takes two lines, «mashinasi» whole', () => {
    const f = fit('Kir yuvish mashinasi')
    expect(measure('mashinasi', f.px)).toBeLessThanOrEqual(f.width)
    expect(measure('Kir yuvish', f.px)).toBeLessThanOrEqual(f.width)
    expect(f.px).toBeGreaterThanOrEqual(8)
  })

  it('a short name keeps the full icon and size', () => {
    expect(fit('Rang')).toMatchObject({ px: 11, iconPx: 20 })
  })

  it('one long word stays on one line, under the smaller icon: «Santexnika» is not broken', () => {
    const f = fit('Santexnika')
    expect(measure('Santexnika', f.px)).toBeLessThanOrEqual(f.width)
    expect(f.iconPx).toBe(14)
    // On one line: its baseline is nearer the middle than a second line's would be.
    const oneLine = (14 + 2 + 1.1 * f.px) / 2 - 0.2 * f.px
    expect(f.width).toBeLessThanOrEqual(chord(oneLine))
    expect(f.width).toBeGreaterThan(chord(oneLine + 1.1 * f.px / 2))
  })

  it('without a canvas (jsdom) it falls back to counting letters', () => {
    const f = arcLabelFit('Sochiq quritgich', { btn: 56, base: 11, measure: () => null })
    expect(f.px).toBe(11)
    expect(f.width).toBeGreaterThan(0)
  })
})
