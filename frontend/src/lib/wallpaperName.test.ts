/**
 * Phone QA 2026-12, K12: some wallpapers showed their upload's file name, «_ (21).jpeg». Until the
 * library's names are fixed (a data change, docs/qa), a name that is only a file name is shown cleaned.
 */
import { describe, it, expect } from 'vitest'
import { wallpaperName } from './wallpaperName'

describe('wallpaperName', () => {
  it('a bare numbered file name: the kind and its number', () => {
    expect(wallpaperName('_ (21).jpeg', 'Oboy')).toBe('Oboy 21')
    expect(wallpaperName('302163456270052180.jpeg', 'Oboy')).toBe('Oboy')
  })
  it('a file name with words: the words, without the extension and the underscores', () => {
    expect(wallpaperName('B059A_BEIGE.jpeg', 'Oboy')).toBe('B059A BEIGE')
    expect(wallpaperName('Buell _ Pearl _ TFC1937.jpeg', 'Oboy')).toBe('Buell Pearl TFC1937')
    expect(wallpaperName('wood09_1.jpg', 'Oboy')).toBe('wood09 1')
  })
  it('a real name is left alone', () => {
    expect(wallpaperName("Gulli bej", 'Oboy')).toBe('Gulli bej')
    expect(wallpaperName('Римский камень', 'Oboy')).toBe('Римский камень')
  })
})
