/** Phone QA 2026-12-03 K12: the pattern and light names stood in English in the Uzbek Studio. */
import { describe, it, expect } from 'vitest'
import i18n from '@/i18n'
import { FLOOR_PATTERN_DEFS } from '@/lib/floorGeometry'
import { LIGHT_TYPES } from '@/lib/lightCatalog'

const ENGLISH = ['Herringbone', 'Double Herringbone', 'Chevron', 'Wood Strip', 'Brick Bond', 'Stake Bond', 'Downlight']

describe('floor pattern and light names', () => {
  it('are Uzbek and Russian, not the English ones', () => {
    for (const lng of ['uz', 'ru']) {
      const t = i18n.getFixedT(lng)
      const names = [...FLOOR_PATTERN_DEFS.map((d) => t(d.labelKey)), ...LIGHT_TYPES.map((l) => t(l.nameKey))]
      for (const n of names) expect(ENGLISH, `${lng}: ${n}`).not.toContain(n)
    }
  })
})
