/** Owned («Sizniki») pieces: the replace picker swaps the piece and selects the new one, and a
 *  selected piece that is hidden lets go of the selection (final review I2, M-d). */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, cleanup, render, renderHook, fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { useRoomStore } from '@/store/roomStore'

vi.mock('@/components/studio/AddObjectSheet', () => ({
  AddObjectSheet: ({ onPick, onClose, initialCategory }: { onPick?: (id: string) => void; onClose: () => void; initialCategory?: string | null }) => (
    <div>
      <span data-testid="cat">{String(initialCategory)}</span>
      <button onClick={() => { onPick?.('chair'); onClose() }}>pick</button>
    </div>
  ),
}))

import { OwnedReplacePicker } from '../ThreeDOverlaySheets'
import { useDropHiddenSelection } from '../useDropHiddenSelection'

const sofa = { id: 'o1', furniture_id: 'sofa', x: 100, y: 200, rotation: 0, owned: true as const }

beforeEach(() => {
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ furniture: [sofa], washers: [], catalogFurniture: [{ id: 'sofa', category: 'divan' } as never] })
})
afterEach(cleanup)

describe('OwnedReplacePicker', () => {
  it('scopes to the category, replaces on pick, hands back the new id and closes', () => {
    const spy = vi.spyOn(useRoomStore.getState(), 'replaceOwnedFurniture')
    const onClose = vi.fn(); const onReplaced = vi.fn()
    render(<OwnedReplacePicker ownedId="o1" onClose={onClose} onReplaced={onReplaced} />)
    expect(screen.getByTestId('cat').textContent).toBe('divan')
    fireEvent.click(screen.getByText('pick'))
    expect(spy).toHaveBeenCalledWith('o1', 'chair')
    const newId = useRoomStore.getState().furniture.find((f) => f.furniture_id === 'chair')?.id
    expect(newId).toBeTruthy()
    expect(onReplaced).toHaveBeenCalledWith(newId)
    expect(onClose).toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('useDropHiddenSelection', () => {
  it('a selected owned piece set to «Olib tashlanadi» leaves nothing selected', () => {
    const { result } = renderHook(() => {
      const [sel, setSel] = useState<string | null>('o1')
      useDropHiddenSelection(sel, setSel)
      return sel
    })
    expect(result.current).toBe('o1')
    act(() => useRoomStore.getState().setOwnedFurnitureChoice('o1', 'removed'))
    expect(result.current).toBeNull()
  })
  it('a staying owned piece keeps the selection', () => {
    const { result } = renderHook(() => {
      const [sel, setSel] = useState<string | null>('o1')
      useDropHiddenSelection(sel, setSel)
      return sel
    })
    expect(result.current).toBe('o1')
  })
})
