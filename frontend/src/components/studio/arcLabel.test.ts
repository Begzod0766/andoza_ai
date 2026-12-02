/**
 * W4 (phone QA 2026-12-02): the rings' names were cut to «Santex…», «Kir yu…», «Санте…». They wrap
 * onto two lines now, a word too long for the button breaks (hyphenated where the browser knows the
 * language), and such a word gets a slightly smaller face.
 */
import { describe, expect, it } from 'vitest'
import { ARC_LABEL, arcLabelPx, arcLabelWraps } from './arcLabel'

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
