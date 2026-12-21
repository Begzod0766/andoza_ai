import { describe, expect, it } from 'vitest'
import type { PlacedLight } from '@/store/types'
import { poolFixtures } from '../fixturePool'

const lamp = (i: number, type?: string): PlacedLight => ({
  id: String(i), xMm: 1000 + i * 100, zMm: 1500, type,
})

describe.each([false, true])('fixture pool (high quality: %s)', high => {
  it('lights any single active lamp, even between switched-off lamps', () => {
    const lights = Array.from({ length: 11 }, (_, i) => ({ ...lamp(i), off: true }))
    expect(poolFixtures([], high)).toEqual([])
    expect(poolFixtures(lights, high)).toEqual([])
    for (const light of lights) {
      light.off = false
      expect(poolFixtures(lights, high)).toEqual([{ light, heads: [0], intensityScale: 1.4 }])
      light.off = true
    }
  })

  it.each(['track', 'led_track'])('uses all four heads of one %s without multiplying the output', type => {
    const light = lamp(0, type)
    expect(poolFixtures([light], high)).toEqual([{ light, heads: [0, 1, 2, 3], intensityScale: 0.35 }])
  })

  it('gives both rails equal shares and spreads their beams', () => {
    const pool = poolFixtures([lamp(0, 'track'), lamp(1, 'led_track')], high)
    expect(pool.map(p => p.heads)).toEqual(high ? [[0, 1, 2, 3], [0, 1, 2, 3]] : [[0, 3], [0, 3]])
  })

  it('keeps a bounded emitter count and equal output per active fixture', () => {
    const budget = high ? 8 : 4
    for (let size = 1; size <= 20; size++) {
      const lights = Array.from({ length: size }, (_, i) => lamp(i, i % 2 ? 'bra' : 'track'))
      const pool = poolFixtures(lights, high)
      expect(new Set(pool.map(p => p.light.id)).size).toBe(Math.min(size, high ? 4 : 2))
      expect(pool.flatMap(p => p.heads).length).toBeLessThanOrEqual(budget)
      for (const p of pool) {
        expect(p.intensityScale * p.heads.length).toBeCloseTo(1.4 / pool.length)
        expect(new Set(p.heads).size).toBe(p.heads.length)
        if (p.light.type === 'bra') expect(p.heads).toEqual([0])
      }
    }
  })
})
