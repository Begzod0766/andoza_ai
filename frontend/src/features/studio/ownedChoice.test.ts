import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import { ownedChoiceHandler } from './ownedChoice'

describe('ownedChoiceHandler', () => {
  const setChoice = vi.fn()
  beforeEach(() => {
    setChoice.mockReset()
    useRoomStore.setState({ setOwnedFurnitureChoice: setChoice } as never)
  })
  it('«Almashtiriladi» opens the picker and lets go of the selection', () => {
    const replace = vi.fn(); const deselect = vi.fn()
    ownedChoiceHandler('o1', replace, deselect)('replaced')
    expect(replace).toHaveBeenCalledWith('o1')
    expect(deselect).toHaveBeenCalled()
    expect(setChoice).not.toHaveBeenCalled()
  })
  it('«Olib tashlanadi» goes to the store and lets go of the selection', () => {
    const replace = vi.fn(); const deselect = vi.fn()
    ownedChoiceHandler('o1', replace, deselect)('removed')
    expect(setChoice).toHaveBeenCalledWith('o1', 'removed')
    expect(deselect).toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })
  it('«Qoladi» goes to the store and keeps the selection', () => {
    const replace = vi.fn(); const deselect = vi.fn()
    ownedChoiceHandler('o1', replace, deselect)('stays')
    expect(setChoice).toHaveBeenCalledWith('o1', 'stays')
    expect(deselect).not.toHaveBeenCalled()
  })
})
