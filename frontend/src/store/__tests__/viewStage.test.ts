import { describe, it, expect, beforeEach } from 'vitest'
import { useRoomStore } from '@/store/roomStore'

describe('viewStage (spec 2026-11-18): the stage the 3D draws', () => {
  beforeEach(() => { useRoomStore.getState().resetRoom(); useRoomStore.setState({ viewStage: 'full' }) })
  it("opens at 'full', the finished room", () => {
    expect(useRoomStore.getState().viewStage).toBe('full')
  })
  it('is set, and is view state only: not saved, not an undo step, not dirty', () => {
    useRoomStore.setState({ isDirty: false })
    const undoBefore = useRoomStore.temporal.getState().pastStates.length
    useRoomStore.getState().setViewStage('pol')
    expect(useRoomStore.getState().viewStage).toBe('pol')
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(useRoomStore.temporal.getState().pastStates.length).toBe(undoBefore)
    const saved = useRoomStore.persist.getOptions().partialize!(useRoomStore.getState()) as Record<string, unknown>
    expect('viewStage' in saved).toBe(false)
  })
  // Mobile measure 2026-12-10 (#3): /studio/:id?phase=suvoq drew the bare room, then the room's
  // server copy loaded (StudioPage: resetRoom + loadRoom) and put the view back to the finished
  // room ~1.2 s later. The stage is the 3D page's to set (on open, per room, and back to 'full'
  // when it closes); loading a room's data leaves it alone.
  it('resetting or loading the room keeps the stage the 3D page opened at', () => {
    useRoomStore.getState().setViewStage('suvoq')
    useRoomStore.getState().resetRoom()
    expect(useRoomStore.getState().viewStage).toBe('suvoq')
  })
})
