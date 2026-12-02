/**
 * QA X1 (2026-12-02): a wizard room's saved colour and two washers were wiped
 * the first time it was reopened. The layout backfill wrote
 * `{ ...room.state, layoutPos }`, but the studio's `room` has no `state`, so
 * the PATCH carried `{ layoutPos }` alone and the API replaced the whole state
 * with it. The backfill now saves through onSave (the store serialiser) and
 * never writes a state of its own.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { Room } from '@/lib/api'
import { useRoomStore } from '@/store/roomStore'

const api = vi.hoisted(() => ({ updateRoom: vi.fn() }))
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<object>()), ...api }))

import { useLayoutPosBackfill } from '../useLayoutPosBackfill'

const ROOM = 'room-1'
const room = (id: string, state: Record<string, unknown> | null = null) =>
  ({ id, apartment_id: 'apt-1', state, geometry: null } as unknown as Room)

/** A room with saved edits (finishes, two washers) and no position yet. */
function seedSavedRoom() {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState((s) => ({
    roomId: ROOM,
    layoutPos: null,
    designState: { ...s.designState, wallColor: '#3366aa' },
    washers: [{ id: 'w1' }, { id: 'w2' }] as unknown as typeof s.washers,
  }))
}

describe('useLayoutPosBackfill', () => {
  beforeEach(() => {
    api.updateRoom.mockReset()
    seedSavedRoom()
  })

  it('saves the position through onSave with the rest of the room kept — never a state write of its own', async () => {
    let saved: ReturnType<typeof useRoomStore.getState> | null = null
    const onSave = vi.fn(async () => { saved = useRoomStore.getState() })

    renderHook(() => useLayoutPosBackfill({
      aptRooms: [room(ROOM)], roomId: ROOM, roomReady: true, W: 4, D: 3, onSave,
    }))

    expect(onSave).toHaveBeenCalledTimes(1)
    expect(api.updateRoom).not.toHaveBeenCalled()
    expect(saved!.layoutPos).not.toBeNull()
    expect(saved!.designState.wallColor).toBe('#3366aa')
    expect(saved!.washers).toHaveLength(2)
  })

  it('is no step of the undo history: a new room opens with Undo off (phone QA 2026-12-02 W6)', () => {
    // As loadRoom leaves it: the room is the starting point, nothing to undo.
    useRoomStore.temporal.getState().clear()
    // Past the history's 400 ms coalescing window, so a recorded write would show.
    const later = Date.now() + 10_000
    const now = vi.spyOn(Date, 'now').mockReturnValue(later)
    try {
      renderHook(() => useLayoutPosBackfill({
        aptRooms: [room(ROOM)], roomId: ROOM, roomReady: true, W: 4, D: 3, onSave: vi.fn(async () => {}),
      }))
      expect(useRoomStore.getState().layoutPos).not.toBeNull()
      expect(useRoomStore.temporal.getState().pastStates).toHaveLength(0)
      // And the history still records the user's own edits after it.
      now.mockReturnValue(later + 10_000)
      useRoomStore.setState({ washers: [] })
      expect(useRoomStore.temporal.getState().pastStates).toHaveLength(1)
    } finally {
      now.mockRestore()
    }
  })

  it('waits until the room has loaded — a save before then could write an empty store over it', () => {
    const onSave = vi.fn(async () => {})
    const { rerender } = renderHook(({ ready }) => useLayoutPosBackfill({
      aptRooms: [room(ROOM)], roomId: ROOM, roomReady: ready, W: 4, D: 3, onSave,
    }), { initialProps: { ready: false } })
    expect(onSave).not.toHaveBeenCalled()
    expect(useRoomStore.getState().layoutPos).toBeNull()
    rerender({ ready: true })
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('leaves a positioned room, and a store holding another room, alone', () => {
    const onSave = vi.fn(async () => {})
    useRoomStore.setState({ layoutPos: { x: 1, z: 2 } })
    renderHook(() => useLayoutPosBackfill({
      aptRooms: [room(ROOM)], roomId: ROOM, roomReady: true, W: 4, D: 3, onSave,
    }))
    useRoomStore.setState({ layoutPos: null, roomId: 'other' })
    renderHook(() => useLayoutPosBackfill({
      aptRooms: [room(ROOM)], roomId: ROOM, roomReady: true, W: 4, D: 3, onSave,
    }))
    expect(onSave).not.toHaveBeenCalled()
    expect(api.updateRoom).not.toHaveBeenCalled()
  })
})
