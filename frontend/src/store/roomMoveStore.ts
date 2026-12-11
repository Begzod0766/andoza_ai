import { create } from 'zustand'

/**
 * Whether the 3D view is in "move rooms" mode — switched by the button beside
 * the lock, read inside the canvas where the arrows are drawn and dragged.
 * Not remembered: it is a tool you pick up and put down, not a preference.
 */
/** What a drag does in the mode: slide a room by its arrow, or move one of
 *  its walls by the dots on the floor. Kept apart so a press meant for the
 *  arrow never resizes the room (prod QA 2026-12-03). */
export type RoomMoveTool = 'move' | 'resize'

interface RoomMoveState {
  active: boolean
  tool: RoomMoveTool
  toggle(): void
  set(active: boolean): void
  setTool(tool: RoomMoveTool): void
}

export const useRoomMoveStore = create<RoomMoveState>((set) => ({
  active: false,
  tool: 'move',
  // Picked up again, the mode starts on moving.
  toggle: () => set((s) => ({ active: !s.active, tool: 'move' })),
  set: (active) => set({ active, tool: 'move' }),
  setTool: (tool) => set({ tool }),
}))
