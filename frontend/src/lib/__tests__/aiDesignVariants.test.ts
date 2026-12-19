import { describe, expect, it } from 'vitest'
import type { AiDesignPlan } from '@/lib/api'
import { avoidOf } from '@/lib/aiDesignVariants'

describe('avoidOf', () => {
  it('keeps the shop ids of the wallpaper and floor, never the menu labels', () => {
    const plan = {
      title: '', summary: '', warnings: [], lights: [{ type: 'pendant', zone: 'center' }], furniture: [],
      walls: { main: { type: 'shop_oboy', id: 'wp-1', name: 'Jakon' } },
      floor: { type: 'shop_floor', id: 'fl-2', name: 'HARO' },
    } as unknown as AiDesignPlan
    expect(avoidOf(plan)).toEqual({
      wall_color: null, paint_id: null, wallpaper_id: 'wp-1', accent_wall: null, accent_color: null,
      floor_id: 'fl-2', floor_type: 'shop_floor', lights: ['pendant'],
    })
  })
})
