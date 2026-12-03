/**
 * W4 (phone QA 2026-12-02): the rings' names were cut to «Santex…», «Kir yu…», «Санте…». They wrap
 * onto two lines now, a word too long for the button breaks (hyphenated where the browser knows the
 * language), and such a word gets a slightly smaller face.
 */
import { describe, expect, it } from 'vitest'
import { ARC_LABEL, arcLabelPx, arcLabelText, arcLabelWraps } from './arcLabel'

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
