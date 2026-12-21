import type { ReactNode } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import { useViewLockStore } from '@/store/viewLockStore'
import { SwapButtons } from '../RoomShell'

vi.mock('@react-three/drei', async (original) => ({
  ...(await original<typeof import('@react-three/drei')>()),
  Html: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const originalRoom = useRoomStore.getState()
const originalLock = useViewLockStore.getState()

afterEach(() => {
  useRoomStore.setState(originalRoom)
  useViewLockStore.setState(originalLock)
})

it('blocks an in-flight door/window swap, hides the control while locked and restores it after unlocking', () => {
  const swap = vi.fn()
  useRoomStore.setState({
    swapAdjacentElements: swap,
    geometry: { walls: [{ id: 'A', length: 4000, elements: [
      { id: 'door', type: 'eshik', position: 200, width: 900, height: 2100, sill_height: 0 },
      { id: 'win', type: 'deraza', position: 1800, width: 1200, height: 1400, sill_height: 800 },
    ] }] },
  })
  useViewLockStore.setState({ locked: false })
  render(<SwapButtons W={4} D={3} H={2.7} />)
  const control = screen.getByRole('button')
  act(() => {
    useViewLockStore.setState({ locked: true })
    fireEvent.click(control)
  })
  expect(swap).not.toHaveBeenCalled()
  expect(screen.queryByRole('button')).toBeNull()
  act(() => { useViewLockStore.setState({ locked: false }) })
  fireEvent.click(screen.getByRole('button'))
  expect(swap).toHaveBeenCalledTimes(1)
  expect(swap).toHaveBeenCalledWith('A', 'door', 'win')
})
