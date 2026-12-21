import { describe, expect, it } from 'vitest'
import { LIGHTING_MOODS } from '@/lib/api'
import { hasDaylight, moodsFor, SUN_MOOD_FALLBACK } from '@/lib/daylight'

const wall = (...types: Array<'deraza' | 'eshik' | 'balkon'>) => ({ elements: types.map((type) => ({ type })) as never })

describe('hasDaylight', () => {
  it('a window or a balcony door lets daylight in', () => {
    expect(hasDaylight([wall(), wall('deraza')])).toBe(true)
    expect(hasDaylight([wall('balkon')])).toBe(true)
  })

  it('no opening, or doors only, is a room with no daylight', () => {
    expect(hasDaylight([wall(), wall(), wall(), wall()])).toBe(false)
    expect(hasDaylight([wall('eshik'), wall()])).toBe(false)
  })

  it('unknown walls are left as daylight', () => {
    expect(hasDaylight([])).toBe(true)
    expect(hasDaylight(undefined)).toBe(true)
  })
})

describe('moodsFor', () => {
  it('offers every mood when daylight comes in', () => {
    expect(moodsFor(LIGHTING_MOODS, true)).toEqual([...LIGHTING_MOODS])
  })

  it('offers only the lamp-lit moods in a room with no daylight', () => {
    expect(moodsFor(LIGHTING_MOODS, false)).toEqual(['ambient_light', 'warm_lamps', 'dimmed_mood'])
  })

  it('every sun mood falls back to a mood that is offered without daylight', () => {
    const offered = moodsFor(LIGHTING_MOODS, false)
    for (const to of Object.values(SUN_MOOD_FALLBACK)) expect(offered).toContain(to)
  })
})
