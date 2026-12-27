/**
 * A tap on a neighbouring room in the flat view opens it and keeps the flat (2026-12-19). It opened it
 * alone (2026-12-27): StudioPage takes its 3D page down until the next room is in the store, so the
 * room opened gets a new page, and the new page did not know the flat was showing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, render, act } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import { keepFocusOnNextSwitch, useRoomFocus } from '../three-d/useRoomFocus'
import type { StudioContext } from '../three-d/studioContext'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

const server = Object.fromEntries(['A', 'B'].map((id) => [id, {
  id, apartment_id: 'apt', name: id, room_type: 'mehmonxona', state: { name: id }, updated_at: '2026-12-27T10:00:00Z',
  length: 4, width: 3, ceiling_height: 2.7, area: 12,
}]))
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: async (id: string) => structuredClone(server[id]),
  getRooms: async () => Object.values(server),
  updateRoom: async (id: string) => structuredClone(server[id]),
}))

import StudioPage from '../StudioPage'

let showFlat = () => {}
let openRoom: (id: string, keepFlat?: boolean) => void = () => {}
/** The 3D page's part in a switch: its focus, and what it does on a tapped room (`onSwitchRoom`). */
function Scene() {
  const { room } = useOutletContext<StudioContext>()
  const [focused, setFocused] = useRoomFocus(room.id, '')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  showFlat = () => setFocused(null)
  openRoom = (id, keepFlat) => {
    queryClient.setQueryData(['room', id], structuredClone(server[id]))
    if (keepFlat) keepFocusOnNextSwitch()
    navigate(`/studio/${id}`)
  }
  return <p>{`${room.id} open, ${focused ?? 'flat'} shown`}</p>
}

beforeEach(async () => {
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/studio/A']}>
        <Routes>
          <Route path="/studio/:roomId" element={<StudioPage />}><Route index element={<Scene />} /></Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  expect(await screen.findByText('A open, A shown')).toBeVisible()
  act(() => showFlat())
  expect(screen.getByText('A open, flat shown')).toBeVisible()
})

describe('opening another room from the flat view', () => {
  it('a tap on the room keeps the flat', async () => {
    act(() => openRoom('B', true))
    expect(await screen.findByText(/^B open/)).toHaveTextContent('B open, flat shown')
  })

  it('its mark, or the room list, shows it alone', async () => {
    act(() => openRoom('B'))
    expect(await screen.findByText(/^B open/)).toHaveTextContent('B open, B shown')
  })
})
