import { create } from 'zustand'
import type * as THREE from 'three'
import { useRoomStore } from '@/store/roomStore'
import type { RoomGeometry } from '@/store/types'
import { wallWalk, type RiserAt } from '@/lib/plumbingRuns'
import type { SchemeKind } from '@/lib/pipeScheme'

/** A selected pipe: the tapped spot on the walls, and the polyline it lies on (`key`) for the highlight. */
export interface PipeSel {
  kind: SchemeKind
  group: 'water' | 'drain'
  at: RiserAt
  world: [number, number, number]
  key: string
}

/**
 * Which pipe is selected (PR4, 2026-11-24): a store, as fixtureSelection is, because the pipes live in the
 * R3F canvas. One of the studio's exclusive selections: useExclusiveSelection clears it, and so does a
 * switch of the 3D's stage.
 */
export const usePipeSelection = create<{ sel: PipeSel | null; select(sel: PipeSel | null): void }>((set) => ({
  sel: null,
  select: (sel) => set({ sel }),
}))

// A pipe card belongs to the stage it was opened at.
let stage = useRoomStore.getState().viewStage
useRoomStore.subscribe((s) => {
  if (s.viewStage === stage) return
  stage = s.viewStage
  if (usePipeSelection.getState().sel) usePipeSelection.getState().select(null)
})

/** The wall-walk spot nearest a world point, mm along its wall (clamped, rounded). */
export function pipeSpotAt(geometry: RoomGeometry, world: THREE.Vector3): RiserAt {
  let best: { wallId: string; positionMm: number; d: number } | null = null
  for (const w of wallWalk(geometry)) {
    const t = Math.min(w.lengthM, Math.max(0, (world.x - w.startX) * w.dirX + (world.z - w.startZ) * w.dirZ))
    const d = Math.hypot(world.x - (w.startX + w.dirX * t), world.z - (w.startZ + w.dirZ * t))
    if (!best || d < best.d) best = { wallId: w.id, positionMm: Math.round(t * 1000), d }
  }
  return best ? { wallId: best.wallId, positionMm: best.positionMm } : { wallId: '', positionMm: 0 }
}
