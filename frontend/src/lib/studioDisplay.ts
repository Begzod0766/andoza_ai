import { createContext } from 'react'
import { create } from 'zustand'
import type { SurfaceTier } from './studioSurfaces'

export const SurfaceQuality = createContext<SurfaceTier>('standard')
export type DisplayMode = SurfaceTier | 'auto'
const key = 'andoza.studio.quality.v1'
function read(): DisplayMode {
  try {
    const saved = localStorage.getItem(key)
    if (saved === 'standard' || saved === 'mobile' || saved === 'ultra') return saved
  } catch { /* storage may be disabled */ }
  return 'auto'
}

// A device setting, intentionally independent of project history, autosave
// and export. A user can open the same room on devices with different GPUs.
export const useStudioDisplay = create<{
  mode: DisplayMode
  choose(mode: DisplayMode): void
  open: boolean
  show(open: boolean): void
}>(set => ({
  mode: read(),
  choose(mode) {
    try { localStorage.setItem(key, mode) } catch { /* session-only */ }
    set({ mode })
  },
  open: false,
  show: (open) => set({ open }),
}))
