import { createContext } from 'react'
import type { SurfaceTier } from './studioSurfaces'

// Only a rendering budget. No user preference, room data or view switch.
export const SurfaceQuality = createContext<SurfaceTier>('standard')
export const DENSE_TOUCH_LOAD = 16

export function surfaceBudget(touch: boolean, pieces: number, level: number, retry: number, lowPower = false): SurfaceTier {
  if (retry > 0 || level >= 2) return 'limited'
  if ((touch && (lowPower || pieces >= DENSE_TOUCH_LOAD)) || pieces >= 40) return 'standard'
  return 'full'
}
