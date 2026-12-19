/** A picked shop rail's colour on the 3D rails of its kind (seller catalogue step 5, 2026-12-14). */
import { describe, it, expect } from 'vitest'
import { railColour } from '../towelRail'
import type { TowelRail } from '@/store/types'

const rail = (kind?: 'water' | 'electric') => ({ id: 'r', wallId: 'A', positionMm: 500, heightMm: 1000, kind }) as TowelRail

describe('railColour', () => {
  it('chrome when nothing was picked', () => {
    expect(railColour(rail(), undefined)).toBe('#C9CDD2')
    expect(railColour(rail('electric'), { water: '#1F1F1F' })).toBe('#C9CDD2')
  })
  it("the picked rail's colour for its own kind only", () => {
    expect(railColour(rail(), { water: '#1F1F1F' })).toBe('#1F1F1F')
    expect(railColour(rail('water'), { water: '#1F1F1F', electric: '#C8A24A' })).toBe('#1F1F1F')
    expect(railColour(rail('electric'), { water: '#1F1F1F', electric: '#C8A24A' })).toBe('#C8A24A')
  })
  it('ignores a colour that is not #RRGGBB', () => {
    expect(railColour(rail(), { water: 'red' })).toBe('#C9CDD2')
  })
})
