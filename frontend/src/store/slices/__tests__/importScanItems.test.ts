import { describe, it, expect, afterEach, vi } from 'vitest'
import { useRoomStore, UNDO_COALESCE_MS } from '@/store/roomStore'
import { undoRoom } from '@/lib/roomHistory'

afterEach(() => vi.useRealTimers())

describe('importScanItems', () => {
  it('import then undo removes all in one step', () => {
    vi.useFakeTimers()
    vi.setSystemTime(90_000_000)
    useRoomStore.getState().resetRoom()
    useRoomStore.temporal.getState().clear()
    vi.advanceTimersByTime(UNDO_COALESCE_MS + 50)
    useRoomStore.getState().importScanItems({
      furniture: [
        { id: 'a', furniture_id: 'sofa', x: 1, y: 2, rotation: 0, owned: true, scanIndex: 0 },
        { id: 'b', furniture_id: 'bed', x: 3, y: 4, rotation: 0, owned: true, scanIndex: 1 },
      ],
      washers: [{ id: 'w', wallId: 'w1', positionMm: 100, owned: true, scanIndex: 2 }],
    })
    const s = useRoomStore.getState()
    expect(s.furniture).toHaveLength(2)
    expect(s.washers).toHaveLength(1)
    expect(s.isDirty).toBe(true)
    // Same indices again: nothing new.
    useRoomStore.getState().importScanItems({ furniture: [{ id: 'c', furniture_id: 'sofa', x: 1, y: 2, rotation: 0, owned: true, scanIndex: 0 }], washers: [] })
    expect(useRoomStore.getState().furniture).toHaveLength(2)
    expect(undoRoom()).toBe(true)
    expect(useRoomStore.getState().furniture).toHaveLength(0)
    expect(useRoomStore.getState().washers).toHaveLength(0)
  })

  it('adds the plain boxes to the design once (2026-12-19)', () => {
    useRoomStore.getState().resetRoom()
    const box = { id: 'b', scanIndex: 7, xMm: 465, yMm: 301, rotation: 0, widthMm: 1571, depthMm: 1177, heightMm: 465 }
    useRoomStore.getState().importScanItems({ furniture: [], washers: [], boxes: [box] })
    expect(useRoomStore.getState().designState.scanBoxes).toEqual([box])
    expect(useRoomStore.getState().isDirty).toBe(true)
    useRoomStore.getState().importScanItems({ furniture: [], washers: [], boxes: [{ ...box, id: 'again' }] })
    expect(useRoomStore.getState().designState.scanBoxes).toEqual([box])
  })
})
