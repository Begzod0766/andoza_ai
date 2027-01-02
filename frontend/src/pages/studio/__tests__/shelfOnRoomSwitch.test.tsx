/**
 * The studio reads a room into the store (the server's copy, or the one this device kept): the shelf of the
 * user's own models stays whole, with whose it is and which made pieces are empty. Offline there is no list
 * to tell of them again, and a copy of an emptied piece would be back in the room.
 */
import { beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { writeRoomDraft } from '@/lib/roomDraft'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} })) // the list never answers

let server: Record<string, unknown> | null
const saved: Array<Record<string, unknown>> = []
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: async () => { if (!server) throw new TypeError('Failed to fetch'); return structuredClone(server) },
  updateRoom: async (_id: string, body: Record<string, unknown>) => { saved.push(body); return structuredClone(server) },
}))

import StudioPage from '../StudioPage'

const SHELF = {
  userFurniture: [{ id: 'part', name: 'Eshik', emoji: '📦', blobId: 'part', modelPath: 'blob:part', scale: 1, sizeM: { w: 1, d: 1, h: 1 }, hasTextures: false }],
  emptyMade: ['m1'],
  shelfOwner: 'u1',
}
const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/studio/A']}>
      <Routes><Route path="/studio/:roomId" element={<StudioPage />}><Route index element={<p>scene</p>} /></Route></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)

beforeEach(() => {
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useRoomStore.setState({ ...SHELF, roomId: 'B' }) // another room was open
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  server = { id: 'A', apartment_id: 'apt', name: 'Oshxona', room_type: 'oshxona', state: { name: 'Oshxona' }, updated_at: '2026-12-20T09:00:00Z', ceiling_h: 2.7 }
})

it("the server's copy", async () => {
  open()
  await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
  expect(useRoomStore.getState()).toMatchObject(SHELF)
  expect(JSON.parse(localStorage.getItem('andoza-ai-room-draft')!).state).toMatchObject({ emptyMade: ['m1'], shelfOwner: 'u1' })
})

it('the copy of this device, offline', async () => {
  server = null
  writeRoomDraft('u1', 'A', null, { name: 'Qoralama', state: { name: 'Qoralama' } }, { editedAt: Date.now(), apartmentId: 'apt' })
  open()
  await waitFor(() => expect(screen.getByTestId('room-draft-offer')).toBeInTheDocument())
  fireEvent.click(screen.getByText('Tiklash'))
  await waitFor(() => expect(useRoomStore.getState().name).toBe('Qoralama'))
  expect(useRoomStore.getState()).toMatchObject(SHELF)
})

it('an empty piece is in what a save sends, where it stands and in its colours', async () => {
  const piece = { id: 'f', furniture_id: 'm1', name: 'Shkaf', x: 300, y: -900, rotation: 1, colorOverrides: { '*': '#123456' } }
  server = { ...server, state: { name: 'Oshxona', furniture: [piece] } }
  saved.length = 0
  open()
  await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
  act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
  await waitFor(() => expect(saved).toHaveLength(1), { timeout: 4000 })
  expect(saved[0]).toMatchObject({ state: { furniture: [piece] } })
}, 10_000)
