import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, fireEvent, render, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api/client'
import { useRoomStore } from '@/store/roomStore'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

type ServerRoom = {
  id: string; apartment_id: string; name: string; room_type: string | null
  state: Record<string, unknown>; updated_at: string
  length: number; width: number; ceiling_height: number; area: number
}

/** The backend: two rooms of one flat, both named as the wizard names a room. */
let server: Record<string, ServerRoom>
let tick = 0
const stamp = () => `2026-10-27T10:00:${String(++tick).padStart(2, '0')}Z`
function room(id: string, room_type: string | null): ServerRoom {
  return {
    id, apartment_id: 'apt', name: 'Mening xonam', room_type, state: { name: 'Mening xonam' }, updated_at: stamp(),
    length: 4, width: 3, ceiling_height: 2.7, area: 12,
  }
}

const getRoom = vi.fn(async (id: string, _signal: AbortSignal) => structuredClone(server[id]))
const updateRoom = vi.fn(async (id: string, data: Record<string, unknown>) => {
  const r = server[id]
  if ('room_type' in data) r.room_type = data.room_type as string | null
  if (data.state) r.state = data.state as Record<string, unknown>
  r.updated_at = stamp()
  return structuredClone(r)
})
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: (id: string, signal: AbortSignal) => getRoom(id, signal),
  updateRoom: (id: string, data: Record<string, unknown>) => updateRoom(id, data),
}))

import StudioPage from '../StudioPage'

let goTo: (id: string) => void = () => {}
let openFromMenu: (id: string) => void = () => {}
/**
 * The 3D view's room switch, on the same mount (the route has no key): tapping a neighbour seeds
 * its query from the flat's room list (`onSwitchRoom`), then navigates.
 */
function SceneTab({ list }: { list: () => ServerRoom[] }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  goTo = (id) => {
    const target = list().find((r) => r.id === id)
    if (target) queryClient.setQueryData(['room', id], structuredClone(target))
    navigate(`/studio/${id}`)
  }
  // The ⋮ menu's room list (`onOpenRoom`): navigates with nothing seeded, so the room is fetched.
  openFromMenu = (id) => navigate(`/studio/${id}`)
  return <p>scene</p>
}

function renderStudio(at: string, list: () => ServerRoom[] = () => Object.values(server)) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/studio/${at}`]}>
        <Routes>
          <Route path="/studio/:roomId" element={<StudioPage />}>
            <Route index element={<SceneTab list={list} />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return document.querySelector('header')!
}

beforeEach(() => {
  tick = 0
  server = { A: room('A', 'mehmonxona'), B: room('B', 'yotoqxona') }
  getRoom.mockClear()
  updateRoom.mockClear()
  localStorage.clear()
  useRoomStore.getState().resetRoom()
})

describe('each room of a flat keeps its own type', () => {
  // The header's type badge went with the desktop layout (2026-12-06): the type is a ⋮ row
  // (PhoneMenuRows), so what is left here is the store's side of it.
  it("a reload into another room never shows the persisted draft's type as this room's", async () => {
    // Room A was open with type oshxona when the page was reloaded on room B: the store comes back
    // from localStorage (roomId is not persisted), and B is still being fetched.
    useRoomStore.setState({ roomId: 'A', roomType: 'oshxona', name: 'Mening xonam' })
    await useRoomStore.persist.rehydrate()
    useRoomStore.setState({ roomId: null })
    let arrive: (r: ServerRoom) => void = () => {}
    getRoom.mockImplementationOnce(() => new Promise((res) => { arrive = res }))

    renderStudio('B')
    await waitFor(() => expect(getRoom).toHaveBeenCalledWith('B', expect.any(AbortSignal)))
    expect(useRoomStore.getState().roomType).not.toBe('oshxona')

    act(() => arrive(structuredClone(server.B)))
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('B'))
    expect(useRoomStore.getState().roomType).toBe('yotoqxona')
  })

  it("when the next room cannot be fetched, an edit never autosaves the previous room's design into it", async () => {
    renderStudio('A')
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    getRoom.mockImplementationOnce(() => Promise.reject(new Error('HTTP 502')))
    act(() => openFromMenu('B'))
    await waitFor(() => expect(getRoom).toHaveBeenCalledWith('B', expect.any(AbortSignal)))
    updateRoom.mockClear()
    // The store still holds room A; an edit now must not be written to room B's URL.
    act(() => useRoomStore.getState().setDesignState({ floorType: 'tile' }))
    await new Promise((r) => setTimeout(r, 2400))
    expect(updateRoom.mock.calls.filter(([id]) => id === 'B')).toEqual([])
  }, 10_000)
})

describe('studio room loading', () => {
  it.each([404, 500])('hides previous room on JSON HTTP %s and retries the requested id', async (status) => {
    renderStudio('A')
    await screen.findByText('scene')
    getRoom.mockRejectedValueOnce(new ApiError('{"detail":"Room not found"}', status))
    act(() => openFromMenu('B'))
    const alert = await screen.findByRole('alert')
    if (status === 404) expect(alert).toHaveTextContent(/topilmadi/i)
    else expect(alert).not.toHaveTextContent(/topilmadi/i)
    expect(screen.queryByText('scene')).not.toBeInTheDocument()
    expect(screen.queryByText('Mening xonam')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Qayta urinish/i }))
    await screen.findByText('scene')
    expect(useRoomStore.getState().roomId).toBe('B')
  })

  it('aborts at five seconds even if the API promise never settles', async () => {
    vi.useFakeTimers()
    try {
      getRoom.mockImplementationOnce(() => new Promise(() => {}))
      renderStudio('B')
      const signal = getRoom.mock.calls[0][1]
      await act(async () => { await vi.advanceTimersByTimeAsync(4999) })
      expect(signal.aborted).toBe(false)
      await act(async () => { await vi.advanceTimersByTimeAsync(10) })
      expect(signal.aborted).toBe(true)
      expect(screen.getByRole('alert')).toBeInTheDocument()
      expect(screen.queryByText('scene')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
