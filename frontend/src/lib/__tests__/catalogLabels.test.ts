/**
 * Prod QA #453: a kitchen's floor «Santexnika» showed four «Oshxona rakovinasi», no pictures, nothing
 * to tell them apart. Names that repeat get their size as a tag; sizes that repeat too, a number.
 */
import { describe, expect, it } from 'vitest'
import { distinctTags } from '@/lib/catalogLabels'

const f = (name: string, w: number | null, d: number | null) => ({ name, footprint_w: w, footprint_d: d })
const tags = (items: ReturnType<typeof f>[]) => distinctTags(items, (i) => i.name)

describe('distinctTags', () => {
  it('names that are already different get no tag', () => {
    expect(tags([f('Vanna 1', 170, 70), f('Vanna 2', 160, 70)])).toEqual([undefined, undefined])
  })
  it('a repeated name is tagged with its size in cm', () => {
    expect(tags([f('Oshxona rakovinasi', 90, 64), f('Oshxona rakovinasi', 60, 50), f('Unitaz', 40, 65)]))
      .toEqual(['90×64', '60×50', undefined])
  })
  it('sizes rounded to whole cm', () => {
    expect(tags([f('Moyka', 79.6, 50.2), f('Moyka', 60, 50)])).toEqual(['80×50', '60×50'])
  })
  it('same name and same size (or no size): numbered in order', () => {
    expect(tags([f('Rakovina', 90, 64), f('Rakovina', 90, 64), f('Rakovina', 50, 40)])).toEqual(['90×64·1', '90×64·2', '50×40'])
    expect(tags([f('Rakovina', null, null), f('Rakovina', null, 40)])).toEqual(['1', '2'])
  })
})
