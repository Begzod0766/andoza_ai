/**
 * What a save said of one room stays with that room (2026-12-28). `/studio/:roomId` keeps the studio mounted
 * when another room of the flat is opened: after a room was found deleted elsewhere, every room opened next
 * said «deleted» too and was never saved. A conflict (409) and a failed save went along the same way.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor, act, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore } from '@/store/roomStore'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { ApiError } from '@/lib/api/client'
import { RoomChangedError } from '@/lib/api/rooms'
import { readRoomDraft, writeRoomDraft } from '@/lib/roomDraft'
import { reloadSafely } from '@/lib/safeReload'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

type Patch = Record<string, unknown>
type ServerRoom = Record<string, unknown> & { id: string; updated_at: string }

/** The backend: two rooms of one flat. `refuse` answers a save of a room with an error instead. */
let server: Record<string, ServerRoom>
let refuse: Record<string, () => unknown>
let tick = 0
const stamp = () => new Date(Date.UTC(2026, 11, 28, 9, 0, ++tick)).toISOString()
const room = (id: string, name: string): ServerRoom => ({
  id, apartment_id: 'apt', name, room_type: 'oshxona', state: { name }, updated_at: stamp(),
  length: 3.5, width: 3, ceiling_height: 2.7, area: 10.5,
})
const notFound = () => new ApiError('{"detail":"Not found"}', 404)

const getRoom = vi.fn(async (id: string) => {
  if (!server[id]) throw notFound()
  return structuredClone(server[id])
})
const updateRoom = vi.fn(async (id: string, data: Patch) => {
  if (refuse[id]) throw refuse[id]()
  if (!server[id]) throw notFound()
  server[id] = { ...server[id], state: data.state, updated_at: stamp() }
  return structuredClone(server[id])
})
const createRoom = vi.fn(async () => room('NEW', 'Yangi'))
const createApartment = vi.fn(async () => ({ id: 'apt2' }))
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: (id: string) => getRoom(id),
  updateRoom: (id: string, data: Patch) => updateRoom(id, data),
  createRoom: () => createRoom(),
  createApartment: () => createApartment(),
}))

import StudioPage from '../StudioPage'

let save: () => Promise<void>
let goTo: (id: string) => void
function Scene() {
  const navigate = useNavigate()
  save = useOutletContext<{ onSave: () => Promise<void> }>().onSave
  goTo = (id) => navigate(`/studio/${id}`)
  return <p>scene</p>
}

/** The studio on room A, with the app's own five minutes of a fetched room staying fresh. */
async function openStudio(at = 'A') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 300_000 } } })}>
      <MemoryRouter initialEntries={[`/studio/${at}`]}>
        <Routes>
          <Route path="/studio/:roomId" element={<StudioPage />}>
            <Route index element={<Scene />} />
            <Route path="ichkarida" element={<Scene />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  if (at === 'A') await opened('A')
}
const opened = async (id: string) => {
  await waitFor(() => expect(useRoomStore.getState().roomId).toBe(id))
  await screen.findByText('scene')
}
const edit = () => act(() => useRoomStore.getState().setDesignState({ waterInlet: !useRoomStore.getState().designState.waterInlet }))
const saveNow = () => act(async () => { await save() })
/** As the 3D view opens another room of the flat (useFlatRoomActions): saved first, then opened. */
const switchTo = async (id: string) => {
  await act(async () => { await save(); goTo(id) })
  await opened(id)
}
/** Back in the browser, or a link: nothing waits for the save on its way. */
const jumpTo = async (id: string) => {
  act(() => goTo(id))
  await opened(id)
}
const savesOf = (id: string) => updateRoom.mock.calls.filter((c) => c[0] === id).length
const deletedText = () => screen.queryByText(/o'chirilgan/i)
/** An edit of the room on screen is saved to that room, and nothing is left to save. */
async function expectSaves(id: string) {
  const before = savesOf(id)
  edit()
  await saveNow()
  expect(savesOf(id)).toBe(before + 1)
  expect(useRoomStore.getState()).toMatchObject({ roomId: id, isDirty: false })
}
/** The next save of room `id` waits for the returned call, which settles it. */
function holdSave(id: string) {
  let answer!: () => void
  const held = new Promise<void>((resolve) => { answer = resolve })
  const real = updateRoom.getMockImplementation()!
  updateRoom.mockImplementationOnce(async (roomId, data) => {
    expect(roomId).toBe(id)
    await held
    return real(roomId, data)
  })
  return () => act(async () => { answer(); await held })
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  tick = 0
  server = { A: room('A', 'Oshxona'), B: room('B', 'Yotoqxona') }
  refuse = {}
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
})

describe('a room deleted elsewhere, then another room opened in the same studio', () => {
  it('the other room opens clean and is saved', async () => {
    await openStudio()
    delete server.A
    edit()
    await saveNow()
    expect(deletedText()).toBeInTheDocument()

    await switchTo('B')
    expect(deletedText()).toBeNull()
    await expectSaves('B')
    expect(savesOf('A')).toBe(1)
    expect(createRoom).not.toHaveBeenCalled()
  })

  it("the other room's unsaved edits are kept on the device and saved before the app reloads itself", async () => {
    await openStudio()
    delete server.A
    edit()
    await switchTo('B')
    edit()
    await waitFor(() => expect(readRoomDraft('u1', 'B')).not.toBeNull())
    const reload = vi.fn()
    await act(async () => { await reloadSafely({ reload }) })
    expect(savesOf('B')).toBe(1)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('back in the deleted room, it still says so and nothing is sent or made again', async () => {
    await openStudio()
    delete server.A
    edit()
    await switchTo('B')
    await expectSaves('B')

    await switchTo('A')
    expect(deletedText()).toBeInTheDocument()
    edit()
    await saveNow()
    expect(savesOf('A')).toBe(1)
    expect(createRoom).not.toHaveBeenCalled()
    expect(createApartment).not.toHaveBeenCalled()
  })

  it('a save answered «not found» after the switch makes no room, and the one on screen stays clean', async () => {
    await openStudio()
    const answer = holdSave('A')
    edit()
    act(() => { void save() })
    await waitFor(() => expect(savesOf('A')).toBe(1))
    delete server.A
    await jumpTo('B')
    await answer()

    expect(createRoom).not.toHaveBeenCalled()
    expect(createApartment).not.toHaveBeenCalled()
    expect(useRoomStore.getState().roomId).toBe('B')
    expect(deletedText()).toBeNull()
    await expectSaves('B')

    await switchTo('A')
    expect(deletedText()).toBeInTheDocument()
    edit()
    await saveNow()
    expect(savesOf('A')).toBe(1)
  })
})

describe('a room changed elsewhere (409), then another room opened in the same studio', () => {
  it('the other room is not asked about it and is saved; the edits are offered back in their own room', async () => {
    await openStudio()
    refuse.A = () => new RoomChangedError()
    edit()
    await switchTo('B')
    expect(screen.queryByTestId('room-conflict')).toBeNull()
    await expectSaves('B')

    await switchTo('A')
    expect(screen.queryByTestId('room-conflict')).toBeNull()
    expect(screen.getByTestId('room-draft-offer')).toBeInTheDocument()
    delete refuse.A
    fireEvent.click(screen.getByText('Tiklash'))
    await saveNow()
    expect(savesOf('A')).toBe(2)
    expect(useRoomStore.getState().isDirty).toBe(false)
  })

  it('the other room opened offline, from its own draft, is saved', async () => {
    await openStudio()
    refuse.A = () => new RoomChangedError()
    edit()
    await saveNow()
    writeRoomDraft('u1', 'B', server.B.updated_at, { name: 'Oflayn', state: { name: 'Oflayn' } }, { apartmentId: 'apt' })
    getRoom.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    act(() => goTo('B'))
    fireEvent.click(await screen.findByText('Tiklash'))
    await opened('B')
    await saveNow()
    expect(savesOf('B')).toBe(1)
    expect(useRoomStore.getState()).toMatchObject({ roomId: 'B', name: 'Oflayn', isDirty: false })
  })

  it('refused after the switch: the same, and the edits are offered however new the other copy is', async () => {
    await openStudio()
    refuse.A = () => new RoomChangedError()
    const answer = holdSave('A')
    edit()
    await waitFor(() => expect(readRoomDraft('u1', 'A')).not.toBeNull())
    act(() => { void save() })
    await waitFor(() => expect(savesOf('A')).toBe(1))
    await jumpTo('B')
    await answer()
    expect(screen.queryByTestId('room-conflict')).toBeNull()
    await expectSaves('B')
    expect(readRoomDraft('u1', 'A')).toMatchObject({ conflict: true })
  })

  it.each(['Mening nusxamni saqlash (ustiga yozish)', 'Boshqa qurilmadagi nusxani ochish'])(
    '«%s» still being fetched when the other room opens leaves that room alone', async (choice) => {
      await openStudio()
      refuse.A = () => new RoomChangedError()
      edit()
      await saveNow()
      let arrive!: () => void
      getRoom.mockImplementationOnce((id) => new Promise((resolve) => { arrive = () => resolve(structuredClone(server[id])) }))
      fireEvent.click(await screen.findByText(choice))
      await jumpTo('B')
      await act(async () => { arrive() })

      expect(useRoomStore.getState()).toMatchObject({ roomId: 'B', name: 'Yotoqxona', isDirty: false })
      await expectSaves('B')
      expect(screen.queryByTestId('room-conflict')).toBeNull()
    },
  )
})

describe('the save status is of the room on screen', () => {
  it('a failed save of the room left is not shown on the next one', async () => {
    await openStudio()
    refuse.A = () => new ApiError('{"detail":"Bad gateway"}', 502)
    edit()
    await saveNow()
    expect(screen.getByText('Saqlanmadi')).toBeInTheDocument()
    await switchTo('B')
    expect(screen.queryByText('Saqlanmadi')).toBeNull()
    // Nor on the way back: the room is read from the server again.
    delete refuse.A
    await switchTo('A')
    expect(screen.queryByText('Saqlanmadi')).toBeNull()
  })

  it('the first save of a new room says «saved» at the address it gets', async () => {
    useAuthStore.setState({ user: null, isAuthenticated: false })
    server.NEW = room('NEW', 'Yangi')
    await openStudio('local/ichkarida')
    edit()
    await saveNow()
    await opened('NEW')
    expect(createRoom).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/✓ Saqlandi/)).toBeInTheDocument()
  })

  it('a save still on its way at the switch does not leave the next room «saving»', async () => {
    await openStudio()
    const answer = holdSave('A')
    edit()
    act(() => { void save() })
    await screen.findByText(/Saqlanmoqda/)
    await jumpTo('B')
    await answer()
    expect(screen.queryByText(/Saqlanmoqda/)).toBeNull()
    await expectSaves('B')
  })
})
