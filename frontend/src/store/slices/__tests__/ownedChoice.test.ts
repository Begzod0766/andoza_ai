import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useRoomStore, UNDO_COALESCE_MS } from '@/store/roomStore'
import { undoRoom } from '@/lib/roomHistory'
import { isHidden } from '@/lib/ownedItems'

const sofa = { id: 'o1', furniture_id: 'sofa', x: 100, y: 200, rotation: 90, owned: true as const, scanIndex: 0, wallId: 'w1', elevationMm: 900 }

let epoch = 0
// History coalesces edits inside UNDO_COALESCE_MS: start each test in a fresh window.
function fresh() {
  vi.useFakeTimers()
  epoch += 10_000_000
  vi.setSystemTime(epoch)
  useRoomStore.getState().resetRoom()
}
function settle() {
  useRoomStore.temporal.getState().clear()
  vi.advanceTimersByTime(UNDO_COALESCE_MS + 50)
}
afterEach(() => vi.useRealTimers())

describe('owned furniture choice', () => {
  beforeEach(() => {
    fresh()
    useRoomStore.setState({ furniture: [sofa], washers: [] })
    settle()
  })

  it('removed item is hidden but kept in state', () => {
    useRoomStore.getState().setOwnedFurnitureChoice('o1', 'removed')
    const f = useRoomStore.getState().furniture
    expect(f).toHaveLength(1)
    expect(isHidden(f[0])).toBe(true)
    expect(useRoomStore.getState().isDirty).toBe(true)
  })

  it('replace copies the place and links the pieces', () => {
    const id = useRoomStore.getState().replaceOwnedFurniture('o1', 'chair')
    const f = useRoomStore.getState().furniture
    expect(f).toHaveLength(2)
    expect(f.find((x) => x.id === id)).toMatchObject({ furniture_id: 'chair', x: 100, y: 200, rotation: 90, wallId: 'w1', elevationMm: 900 })
    expect(f.find((x) => x.id === 'o1')?.replacedBy).toBe(id)
  })

  it('replace then undo restores one owned item', () => {
    useRoomStore.getState().replaceOwnedFurniture('o1', 'chair')
    expect(undoRoom()).toBe(true)
    const f = useRoomStore.getState().furniture
    expect(f).toHaveLength(1)
    expect(f[0].replacedBy).toBeUndefined()
  })

  it('replace then Qoladi leaves only the owned item', () => {
    useRoomStore.getState().replaceOwnedFurniture('o1', 'chair')
    useRoomStore.getState().setOwnedFurnitureChoice('o1', 'stays')
    const f = useRoomStore.getState().furniture
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ id: 'o1' })
    expect(f[0].replacedBy).toBeUndefined()
    expect(isHidden(f[0])).toBe(false)
  })

  it('replace then Olib tashlanadi drops the replacement', () => {
    useRoomStore.getState().replaceOwnedFurniture('o1', 'chair')
    useRoomStore.getState().setOwnedFurnitureChoice('o1', 'removed')
    const f = useRoomStore.getState().furniture
    expect(f).toHaveLength(1)
    expect(f[0].removed).toBe(true)
  })

  it('a second replace swaps the earlier replacement', () => {
    useRoomStore.getState().replaceOwnedFurniture('o1', 'chair')
    const id2 = useRoomStore.getState().replaceOwnedFurniture('o1', 'table')
    const f = useRoomStore.getState().furniture
    expect(f.map((x) => x.id).sort()).toEqual(['o1', id2].sort())
  })
})

describe('owned washer choice', () => {
  beforeEach(() => {
    fresh()
    useRoomStore.setState({ washers: [{ id: 'w', wallId: 'A', positionMm: 500, owned: true, kind: 'dishwasher', widthMm: 600 }], furniture: [] })
    settle()
  })
  it('replace makes a plain washer and Qoladi removes it', () => {
    const id = useRoomStore.getState().replaceOwnedWasher('w')
    const ws = useRoomStore.getState().washers
    expect(ws.find((x) => x.id === id)).toMatchObject({ wallId: 'A', positionMm: 500, kind: 'dishwasher', widthMm: 600 })
    expect(ws.find((x) => x.id === id)?.owned).toBeUndefined()
    useRoomStore.getState().setOwnedWasherChoice('w', 'stays')
    expect(useRoomStore.getState().washers.map((x) => x.id)).toEqual(['w'])
  })
  it('removed washer is kept but hidden', () => {
    useRoomStore.getState().setOwnedWasherChoice('w', 'removed')
    expect(isHidden(useRoomStore.getState().washers[0])).toBe(true)
  })
})
