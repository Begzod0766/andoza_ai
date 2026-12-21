import type { PlacedLight } from '@/store/types'

export interface PooledFixture {
  light: PlacedLight
  /** Indices in the fixture's local list of beam origins. */
  heads: number[]
  /** Per-head multiplier for the fixture's calibrated intensity. */
  intensityScale: number
}

/** Spread a capped sample across the whole list, including the two ends. */
function sampleIndex(i: number, count: number, available: number): number {
  return count === 1 ? Math.floor(available / 2) : Math.round(i * (available - 1) / (count - 1))
}

export function poolFixtures(lights: PlacedLight[], highQuality: boolean): PooledFixture[] {
  // Never spend the budget on switched-off lamps. In particular a single
  // remaining lamp must light the room regardless of its original index.
  const active = lights.filter(light => !light.off)
  // Keep the ordinary two/four lamp limit. Only multi-head rails can use
  // additional emitters, still capped at four/eight in total.
  const fixtureLimit = highQuality ? 4 : 2
  const budget = fixtureLimit * 2
  const count = Math.min(active.length, fixtureLimit)
  const selected = Array.from({ length: count }, (_, i) => {
    const light = active[sampleIndex(i, count, active.length)]
    const available = light.type === 'track' || light.type === 'led_track' ? 4 : 1
    return { light, available, allocated: 1 }
  })

  // Each selected fixture gets one source first. Share spare slots among
  // rails in rounds so the first track cannot starve the rest of the room.
  let spare = budget - count
  for (let round = 1; round < 4 && spare > 0; round++) {
    for (const fixture of selected) {
      if (spare && fixture.allocated < fixture.available) {
        fixture.allocated++
        spare--
      }
    }
  }
  return selected.map(({ light, available, allocated }) => ({
    light,
    heads: Array.from({ length: allocated }, (_, i) => sampleIndex(i, allocated, available)),
    intensityScale: 1.4 / count / allocated,
  }))
}
