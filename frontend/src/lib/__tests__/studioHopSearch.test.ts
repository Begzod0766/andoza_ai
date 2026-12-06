import { describe, expect, it } from 'vitest'
import { studioHopSearch } from '@/lib/phases'

describe('studioHopSearch (phone QA 2026-12-06 b, #9b)', () => {
  it("drops the wizard's one-time ?phase=", () => {
    expect(studioHopSearch('?phase=quvurlar')).toBe('')
  })
  it("keeps the app's own flags", () => {
    expect(studioHopSearch('?phase=quvurlar&app=1&lang=ru')).toBe('?app=1&lang=ru')
    expect(studioHopSearch('?app=1&focus=1')).toBe('?app=1&focus=1')
  })
  it('leaves an empty query empty', () => {
    expect(studioHopSearch('')).toBe('')
  })
})
