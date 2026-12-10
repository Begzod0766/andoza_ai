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

describe('review fixes', () => {
  beforeEach(() => { fresh(); settle() })
  it('a replacement washer keeps the hidden owned one\'s spot through keepWashers', async () => {
    const { keepWashers } = await import('@/lib/washer')
    const geometry = { walls: ['A', 'B', 'C', 'D'].map((id, i) => ({ id, length: i % 2 ? 2000 : 2500, elements: [] })) } as never
    const owned = { id: 'w', wallId: 'A', positionMm: 1200, owned: true as const }
    useRoomStore.setState({ washers: [owned], furniture: [] })
    const id = useRoomStore.getState().replaceOwnedWasher('w')
    const kept = keepWashers(useRoomStore.getState().washers, geometry, [])
    expect(kept.find((m) => m.id === id)?.positionMm).toBe(1200)
  })
  it('missing ids return empty and change nothing; staying again is a no-op', () => {
    useRoomStore.setState({ furniture: [sofa], washers: [] })
    settle()
    const before = useRoomStore.getState().furniture
    expect(useRoomStore.getState().replaceOwnedFurniture('nope', 'chair')).toBe('')
    expect(useRoomStore.getState().replaceOwnedWasher('nope')).toBe('')
    useRoomStore.getState().setOwnedFurnitureChoice('o1', 'stays')
    expect(useRoomStore.getState().furniture).toBe(before)
    expect(useRoomStore.temporal.getState().pastStates).toHaveLength(0)
  })
})

describe('deleting owned entries', () => {
  beforeEach(() => { fresh(); settle() })
  it('removeFurniture on an owned piece keeps it as removed', () => {
    useRoomStore.setState({ furniture: [sofa], washers: [] })
    useRoomStore.getState().removeFurniture('o1')
    const f = useRoomStore.getState().furniture
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ id: 'o1', removed: true })
  })
  it('removeFurniture on a replaced owned piece drops the replacement too', () => {
    useRoomStore.setState({ furniture: [sofa], washers: [] })
    useRoomStore.getState().replaceOwnedFurniture('o1', 'chair')
    useRoomStore.getState().removeFurniture('o1')
    const f = useRoomStore.getState().furniture
    expect(f).toHaveLength(1)
    expect(f[0].removed).toBe(true)
    expect(f[0].replacedBy).toBeUndefined()
  })
  it('removing the replacement puts the owned piece back to stays', () => {
    useRoomStore.setState({ furniture: [sofa], washers: [] })
    const id = useRoomStore.getState().replaceOwnedFurniture('o1', 'chair')
    useRoomStore.getState().removeFurniture(id)
    const f = useRoomStore.getState().furniture
    expect(f).toHaveLength(1)
    expect(f[0].replacedBy).toBeUndefined()
    expect(isHidden(f[0])).toBe(false)
  })
  it('removeFurnitureMany mixes owned and ordinary ids', () => {
    const chair = { id: 'c1', furniture_id: 'chair', x: 0, y: 0, rotation: 0 }
    const table = { id: 't1', furniture_id: 'table', x: 0, y: 0, rotation: 0 }
    useRoomStore.setState({ furniture: [sofa, chair, table], washers: [] })
    useRoomStore.getState().removeFurnitureMany(['o1', 'c1'])
    const f = useRoomStore.getState().furniture
    expect(f.map((x) => x.id)).toEqual(['o1', 't1'])
    expect(f[0].removed).toBe(true)
  })
  it('removeWasher on an owned washer keeps it as removed', () => {
    useRoomStore.setState({ furniture: [], washers: [{ id: 'w', wallId: 'A', positionMm: 500, owned: true }] })
    useRoomStore.getState().removeWasher('w')
    const ws = useRoomStore.getState().washers
    expect(ws).toHaveLength(1)
    expect(ws[0]).toMatchObject({ id: 'w', removed: true })
  })
  it('removing the replacement washer puts the owned one back to stays', () => {
    useRoomStore.setState({ furniture: [], washers: [{ id: 'w', wallId: 'A', positionMm: 500, owned: true }] })
    const id = useRoomStore.getState().replaceOwnedWasher('w')
    useRoomStore.getState().removeWasher(id)
    const ws = useRoomStore.getState().washers
    expect(ws.map((x) => x.id)).toEqual(['w'])
    expect(isHidden(ws[0])).toBe(false)
  })
  it('an ordinary washer is still deleted', () => {
    useRoomStore.setState({ furniture: [], washers: [{ id: 'p', wallId: 'A', positionMm: 500 }] })
    useRoomStore.getState().removeWasher('p')
    expect(useRoomStore.getState().washers).toEqual([])
  })
})
