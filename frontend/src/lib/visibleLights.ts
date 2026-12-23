import type { PlacedLight } from '@/store/types'

// Older plans may contain repeated placements. Keep the saved entries
// editable in the plan, but render and budget identical emitters once.
export function visibleLights(lights: PlacedLight[]) {
  const seen = new Set<string>()
  return lights.filter(l => {
    const key = JSON.stringify([l.type, l.xMm, l.zMm, l.wallId, l.wallHM, l.dropM,
      l.rotation, l.tiltRad, l.brightnessPct, l.colorK, l.beamDeg, l.off])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
