import type { StateCreator } from 'zustand'
import type { AppliedSurfaces, DesignState, WallCovering, WallPanelSettings } from '../types'
import { DEFAULT_DESIGN_STATE } from '../utils/designStateHelpers'
import type { RoomStore } from '../roomStoreTypes'
import type { ExistingFinish } from '@/lib/existingFinish'
import { deriveSuggestions } from '@/lib/demolitionSuggestions'

/** The DesignState fields the Demontaj suggestions are worked out from (lib/demolitionSuggestions). */
const SUGGESTION_INPUTS = ['wallCoverings', 'floorConfigured', 'floorType', 'existingFinish', 'demolition'] as const

/**
 * `next` with its «AI taklifi» rows worked out again (spec 2026-12-10): a new pick over an old finish
 * suggests its strip, removing the pick removes an unticked one. A room with neither an existing
 * finish nor suggestions is returned as it is, so it never gains the key.
 */
function withSuggestions(state: RoomStore, next: DesignState): DesignState {
  if (!next.existingFinish && !next.demolitionSuggestions) return next
  return { ...next, demolitionSuggestions: deriveSuggestions(next, state.geometry.walls.map((w) => w.id)) }
}

export interface DesignSlice {
  surfaces: AppliedSurfaces
  designState: DesignState

  applySurface(wallId: string, materialId: string): void
  setDesignState(patch: Partial<DesignState>): void
  setFloorTexture(url: string | null): void
  setWallCovering(wallId: string, covering: WallCovering): void
  /** Changes the covering a target already wears (its tile height, its texture mapping). Unlike
   * setWallCovering under ALL, the walls with a covering of their own keep it. */
  tweakWallCovering(wallId: string, covering: WallCovering): void
  setWallPanel(wallId: string, settings: WallPanelSettings): void
  resetDesignState(): void
  /** The room's old finish (from the scan sheet, or «Boshqacha» by hand); null takes it away. */
  setExistingFinish(ef: ExistingFinish | null): void
  /** «Hozirgi holat»: no new finish on `target` (a wall id, 'ALL' or 'floor'), so its old one shows again.
   *  A wall goes back to untagged plaster (ALL clears the per-wall overrides); the floor to unconfigured. */
  restoreExistingFinish(target: string): void
}

export const createDesignSlice: StateCreator<
  RoomStore,
  [],
  [],
  DesignSlice
> = (set) => ({
  surfaces: {},
  designState: DEFAULT_DESIGN_STATE,

  applySurface(wallId, materialId) {
    set((state) => ({
      isDirty: true,
      surfaces: { ...state.surfaces, [wallId]: materialId },
    }))
  },

  setDesignState(patch) {
    set((state) => {
      const next: DesignState = { ...state.designState, ...patch }
      // Render-only (effectiveDesignState): the stored design, which is what gets saved, never has it.
      delete next.renderFloorColor
      const recompute = SUGGESTION_INPUTS.some((k) => k in patch)
      return { designState: recompute ? withSuggestions(state, next) : next, isDirty: true }
    })
  },

  setFloorTexture(url) {
    set((state) => ({ designState: { ...state.designState, floorTexture: url }, isDirty: true }))
  },

  setWallCovering(wallId, covering) {
    set((state) => ({
      designState: withSuggestions(state, {
        ...state.designState,
        // Setting ALL clears per-wall overrides so it genuinely applies everywhere
        wallCoverings: wallId === 'ALL'
          ? { ALL: covering }
          : { ...state.designState.wallCoverings, [wallId]: covering },
      }),
      isDirty: true,
    }))
  },

  tweakWallCovering(wallId, covering) {
    set((state) => ({
      designState: withSuggestions(state, {
        ...state.designState,
        wallCoverings: { ...state.designState.wallCoverings, [wallId]: covering },
      }),
      isDirty: true,
    }))
  },

  setExistingFinish(ef) {
    set((state) => ({ designState: withSuggestions(state, { ...state.designState, existingFinish: ef }), isDirty: true }))
  },

  restoreExistingFinish(target) {
    set((state) => {
      const ds = state.designState
      const next: DesignState = target === 'floor'
        ? { ...ds, floorConfigured: false, floorTexture: null, floorPattern: null }
        : {
            ...ds,
            wallCoverings: target === 'ALL'
              ? { ALL: { kind: 'plaster' } }
              : { ...ds.wallCoverings, [target]: { kind: 'plaster' } },
          }
      return { designState: withSuggestions(state, next), isDirty: true }
    })
  },

  setWallPanel(wallId, settings) {
    set((state) => ({
      designState: {
        ...state.designState,
        wallPanels: wallId === 'ALL'
          ? { ALL: settings }
          : { ...state.designState.wallPanels, [wallId]: settings },
      },
      isDirty: true,
    }))
  },

  resetDesignState() {
    set({ designState: DEFAULT_DESIGN_STATE, isDirty: true })
  },
})
