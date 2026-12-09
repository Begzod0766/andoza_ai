import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/track', () => ({ track: vi.fn() }))

import { track } from '@/lib/track'
import { useRoomStore } from '../roomStore'

describe('furniture events (spec 2026-12-09-studio-user-events-design)', () => {
  beforeEach(() => {
    vi.mocked(track).mockClear()
    useRoomStore.setState({ furniture: [], userFurniture: [], catalogFurniture: [] })
  })

  it('placing notes item_placed with the kind of source, never an id or name', () => {
    useRoomStore.getState().placeFurniture({ id: 'i1', furniture_id: 'sofa-1', x: 0, y: 0, rotation: 0, name: 'Mening divanim' } as never)
    expect(track).toHaveBeenCalledWith('item_placed', { source: 'other' })
  })

  it('removing notes item_removed once, and nothing for an unknown id', () => {
    const s = useRoomStore.getState()
    s.placeFurniture({ id: 'i1', furniture_id: 'sofa-1', x: 0, y: 0, rotation: 0 } as never)
    vi.mocked(track).mockClear()
    s.removeFurniture('nope')
    expect(track).not.toHaveBeenCalled()
    s.removeFurniture('i1')
    expect(track).toHaveBeenCalledWith('item_removed')
  })

  it('removing many notes the count', () => {
    const s = useRoomStore.getState()
    for (const id of ['a', 'b', 'c']) s.placeFurniture({ id, furniture_id: 'x', x: 0, y: 0, rotation: 0 } as never)
    vi.mocked(track).mockClear()
    s.removeFurnitureMany(['a', 'b'])
    expect(track).toHaveBeenCalledWith('item_removed', { count: 2 })
  })
})
