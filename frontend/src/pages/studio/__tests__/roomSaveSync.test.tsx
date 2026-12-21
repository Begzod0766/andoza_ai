/**
 * The studio's save and the room's other copies (tashqi tahlil 01–02, 2026-12-20).
 *
 * 01: the save is guarded by the copy the edits were made on; a room saved on another device since is
 *     refused (409) and the person picks a copy — nothing is sent again by itself, nothing local lost.
 * 02: unsaved edits are kept on the device per account and room, and offered back when the room opens;
 *     an answer to an older save does not mark newer edits saved.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor, act, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { RoomChangedError } from '@/lib/api/rooms'
import { readRoomDraft, writeRoomDraft } from '@/lib/roomDraft'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

const T0 = '2026-12-20T09:00:00.000000+00:00'
const T1 = '2026-12-20T09:05:00.000000+00:00'
const T2 = '2026-12-20T09:06:00.000000+00:00'

let server: Record<string, unknown>
const getRoom = vi.fn(async () => structuredClone(server))
type Patch = Record<string, unknown>
let onPatch: (data: Patch) => Promise<unknown>
const updateRoom = vi.fn((_id: string, data: Patch) => onPatch(data))
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: () => getRoom(),
  updateRoom: (id: string, data: Patch) => updateRoom(id, data),
}))

import StudioPage from '../StudioPage'

let saveFromSheet: () => Promise<void>
function Scene() {
  saveFromSheet = useOutletContext<{ onSave: () => Promise<void> }>().onSave
  return <p>scene</p>
}

function renderStudio() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/studio/A']}>
        <Routes><Route path="/studio/:roomId" element={<StudioPage />}><Route index element={<Scene />} /></Route></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const signIn = (id: string) => useAuthStore.setState({ user: { id } as AuthUser, isAuthenticated: true })
const edit = () => act(() => useRoomStore.getState().setDesignState({ waterInlet: !useRoomStore.getState().designState.waterInlet }))

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  server = {
    id: 'A', apartment_id: 'apt', name: 'Oshxona', room_type: 'oshxona', state: { name: 'Oshxona' }, updated_at: T0,
    length: 3.5, width: 3, ceiling_height: 2.7, area: 10.5,
  }
  onPatch = async () => {
    server = { ...server, updated_at: server.updated_at === T0 ? T1 : T2 }
    return structuredClone(server)
  }
  signIn('u1')
})

describe('01: the save is guarded by the copy it was made on', () => {
  it('waits for a material edit made during an explicit AI save', async () => {
    renderStudio()
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    let resolve!: () => void
    const first = new Promise<void>((done) => { resolve = done })
    onPatch = async (payload) => {
      if (payload.expected_updated_at === T0) await first
      return { ...server, state: payload.state, updated_at: payload.expected_updated_at === T0 ? T1 : T2 }
    }
    edit()
    await act(async () => {
      const saving = saveFromSheet()
      expect(updateRoom).toHaveBeenCalledTimes(1)
      useRoomStore.getState().setDesignState({ ventFan: false })
      resolve()
      await saving
      expect(useRoomStore.getState().isDirty).toBe(false)
    })
    expect(updateRoom).toHaveBeenCalledTimes(2)
    expect(updateRoom.mock.calls[1][1]).toMatchObject({ expected_updated_at: T1, state: { designState: { ventFan: false } } })
  })

  it('sends the updated_at it read, then the one its own save got back', async () => {
    renderStudio()
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    edit()
    await waitFor(() => expect(updateRoom).toHaveBeenCalledTimes(1), { timeout: 4000 })
    expect(updateRoom.mock.calls[0][1].expected_updated_at).toBe(T0)
    await waitFor(() => expect(useRoomStore.getState().isDirty).toBe(false))
    edit()
    await waitFor(() => expect(updateRoom).toHaveBeenCalledTimes(2), { timeout: 4000 })
    expect(updateRoom.mock.calls[1][1].expected_updated_at).toBe(T1)
  }, 15_000)

  it('a 409 asks which copy to keep, sends nothing again by itself and keeps the edits on the device', async () => {
    onPatch = async () => { throw new RoomChangedError() }
    renderStudio()
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    edit()
    await waitFor(() => expect(screen.getByTestId('room-conflict')).toBeInTheDocument(), { timeout: 4000 })
    expect(updateRoom).toHaveBeenCalledTimes(1)
    expect(useRoomStore.getState().isDirty).toBe(true)
    expect(readRoomDraft('u1', 'A')).toMatchObject({ conflict: true, baseUpdatedAt: T0 })
    // More edits while it asks are kept, not sent.
    edit()
    await new Promise((r) => setTimeout(r, 2600))
    expect(updateRoom).toHaveBeenCalledTimes(1)
  }, 15_000)

  it('«Mening nusxamni saqlash» saves over the latest server copy, guarded by it', async () => {
    let refuse = true
    onPatch = async () => {
      if (refuse) throw new RoomChangedError()
      return { ...structuredClone(server), updated_at: T2 }
    }
    renderStudio()
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    edit()
    await waitFor(() => expect(screen.getByTestId('room-conflict')).toBeInTheDocument(), { timeout: 4000 })
    server = { ...server, updated_at: T1, state: { name: 'Boshqa' } }
    refuse = false
    fireEvent.click(screen.getByText("Mening nusxamni saqlash (ustiga yozish)"))
    await waitFor(() => expect(updateRoom).toHaveBeenCalledTimes(2))
    expect(updateRoom.mock.calls[1][1].expected_updated_at).toBe(T1)
    await waitFor(() => expect(useRoomStore.getState().isDirty).toBe(false))
    expect(readRoomDraft('u1', 'A')).toBeNull()
    expect(screen.queryByTestId('room-conflict')).toBeNull()
  }, 15_000)

  it('«Boshqa qurilmadagi nusxani ochish» loads the server copy and drops the draft', async () => {
    onPatch = async () => { throw new RoomChangedError() }
    renderStudio()
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    edit()
    await waitFor(() => expect(screen.getByTestId('room-conflict')).toBeInTheDocument(), { timeout: 4000 })
    server = { ...server, name: 'Yotoqxona', updated_at: T1, state: { name: 'Yotoqxona' } }
    fireEvent.click(screen.getByText('Boshqa qurilmadagi nusxani ochish'))
    await waitFor(() => expect(useRoomStore.getState().name).toBe('Yotoqxona'))
    expect(useRoomStore.getState().isDirty).toBe(false)
    expect(readRoomDraft('u1', 'A')).toBeNull()
    expect(screen.queryByTestId('room-conflict')).toBeNull()
  }, 15_000)
})

describe('02: edits kept on the device', () => {
  it('an answer to an older save does not mark a newer edit saved', async () => {
    let release!: () => void
    onPatch = () => new Promise((resolve) => {
      release = () => resolve({ ...structuredClone(server), updated_at: T1 })
    })
    renderStudio()
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    edit()
    await waitFor(() => expect(updateRoom).toHaveBeenCalledTimes(1), { timeout: 4000 })
    edit() // while the first save is on its way
    await act(async () => { release() })
    expect(useRoomStore.getState().isDirty).toBe(true)
    expect(readRoomDraft('u1', 'A')).not.toBeNull()
    // …and the newer edit is saved after it, guarded by the first save's answer.
    onPatch = async () => ({ ...structuredClone(server), updated_at: T2 })
    await waitFor(() => expect(updateRoom).toHaveBeenCalledTimes(2), { timeout: 4000 })
    expect(updateRoom.mock.calls[1][1].expected_updated_at).toBe(T1)
    await waitFor(() => expect(useRoomStore.getState().isDirty).toBe(false))
    expect(readRoomDraft('u1', 'A')).toBeNull()
  }, 15_000)

  it('a draft newer than the server copy is offered when the room opens, and restored', async () => {
    writeRoomDraft('u1', 'A', T0, { name: 'Mening oshxonam', state: { name: 'Mening oshxonam', furniture: [] } }, { editedAt: Date.now() })
    renderStudio()
    await waitFor(() => expect(screen.getByTestId('room-draft-offer')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Tiklash'))
    expect(useRoomStore.getState().name).toBe('Mening oshxonam')
    expect(useRoomStore.getState().isDirty).toBe(true)
    await waitFor(() => expect(updateRoom).toHaveBeenCalledTimes(1), { timeout: 4000 })
    expect(updateRoom.mock.calls[0][1]).toMatchObject({ name: 'Mening oshxonam', expected_updated_at: T0 })
    await waitFor(() => expect(readRoomDraft('u1', 'A')).toBeNull())
  }, 15_000)

  it("another account on the same device is not offered someone else's draft", async () => {
    writeRoomDraft('u1', 'A', T0, { name: 'Begonaniki', state: { name: 'Begonaniki' } }, { editedAt: Date.now() })
    signIn('u2')
    renderStudio()
    await waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
    expect(screen.queryByTestId('room-draft-offer')).toBeNull()
    expect(useRoomStore.getState().name).toBe('Oshxona')
  })

  it('sign-out removes the drafts', async () => {
    writeRoomDraft('u1', 'A', T0, { name: 'X', state: {} })
    act(() => useAuthStore.getState().logout())
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it('opened offline, the draft is offered and restored', async () => {
    getRoom.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    writeRoomDraft('u1', 'A', T0, { name: 'Oflayn', state: { name: 'Oflayn' } }, { editedAt: Date.now(), apartmentId: 'apt' })
    renderStudio()
    await waitFor(() => expect(screen.getByTestId('room-draft-offer')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Tiklash'))
    expect(useRoomStore.getState()).toMatchObject({ roomId: 'A', apartmentId: 'apt', name: 'Oflayn', isDirty: true })
  })
})
