import { create } from 'zustand'
import { useRoomStore } from '@/store/roomStore'

/** A selected towel rail or machine (a washing machine, dishwasher or kitchen sink). */
export interface FixtureSel {
  kind: 'rail' | 'machine'
  id: string
}

/**
 * Which rail or machine is selected (PR2, 2026-11-24): a tap on one selects it as a tap on furniture does,
 * with an outline and a card of its own, instead of opening the fixtures panel. A store rather than page
 * state because the meshes that are tapped live inside the R3F canvas, where React context does not reach.
 * One of the studio's mutually exclusive selections: useExclusiveSelection clears it.
 */
export const useFixtureSelection = create<{ sel: FixtureSel | null; select(sel: FixtureSel | null): void }>((set) => ({
  sel: null,
  select: (sel) => set({ sel }),
}))

/** Whether this rail or machine is the selected one. */
export const useFixtureSelected = (kind: FixtureSel['kind'], id: string) =>
  useFixtureSelection((s) => s.sel?.kind === kind && s.sel.id === id)

/**
 * Takes a rail or machine out of the room, and out of the selection if it was the selected one: what the
 * hold-to-delete menu in the 3D does, and the × on its row in the Jihozlar panel (phone QA 2026-12-21 F3).
 */
export function removeFixture(sel: FixtureSel): void {
  const rooms = useRoomStore.getState()
  if (sel.kind === 'rail') rooms.removeTowelRail(sel.id)
  else rooms.removeWasher(sel.id)
  const picked = useFixtureSelection.getState()
  if (picked.sel?.id === sel.id) picked.select(null)
}
