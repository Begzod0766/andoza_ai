/**
 * A picture too big for this device's storage is not in the room's draft (the check of PR #721). Restored without
 * it, the room was saved without it, and the picture was gone from the server as well.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor, act, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useRoomStore, DEFAULT_DESIGN_STATE, UNDO_COALESCE_MS } from '@/store/roomStore'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { readRoomDraft } from '@/lib/roomDraft'
import { ApiError } from '@/lib/api/client'
import type { WallCovering } from '@/store/types'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/components/studio/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

const photo = `data:image/jpeg;base64,${'A'.repeat(600_000)}`
const paper: WallCovering = { kind: 'texture', url: photo, color: '#fff', repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0, rotation: 0 }
const T0 = new Date(Date.now() - 3600_000).toISOString()
type Patch = Record<string, unknown>
type Server = Patch & { updated_at: string; state: { ceilingHeight: number; designState: typeof DEFAULT_DESIGN_STATE } }

let server: Server
let online = true
const down = () => { if (!online) throw new TypeError('Failed to fetch') }
const getRoom = vi.fn(async () => { down(); return structuredClone(server) })
const updateRoom = vi.fn(async (_id: string, { expected_updated_at: _, ...data }: Patch) => {
  down()
  server = { ...server, ...structuredClone(data), updated_at: new Date(Date.parse(server.updated_at) + 1000).toISOString() } as Server
  return structuredClone(server)
})
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getRoom: () => getRoom(),
  updateRoom: (id: string, data: Patch) => updateRoom(id, data),
}))

import StudioPage from '../StudioPage'

let save: () => Promise<void>
function Scene() {
  save = useOutletContext<{ onSave: () => Promise<void> }>().onSave
  return <p>scene</p>
}
const renderStudio = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/studio/A']}>
      <Routes><Route path="/studio/:roomId" element={<StudioPage />}><Route index element={<Scene />} /></Route></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 50)) })
const now = () => useRoomStore.getState()
const pictures = ({ wallCoverings, floorTexture }: typeof DEFAULT_DESIGN_STATE) => [wallCoverings.A, floorTexture]

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  online = true
  now().resetRoom()
  server = {
    id: 'A', apartment_id: 'apt', room_type: 'oshxona', updated_at: T0, name: 'Oshxona', ceiling_h: 2.7, surfaces: {},
    length: 3.5, width: 3, ceiling_height: 2.7, area: 10.5,
    state: { name: 'Oshxona', ceilingHeight: 2700, designState: { ...DEFAULT_DESIGN_STATE, wallCoverings: { ...DEFAULT_DESIGN_STATE.wallCoverings, A: paper }, floorTexture: photo } } as never,
  }
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
})

/** The ceiling changed with no connection, the page closed, and nothing of it left in memory. */
async function editedOffline(edit = () => now().setCeilingHeight(3210)) {
  const studio = renderStudio()
  await waitFor(() => expect(now().roomId).toBe('A'))
  await settle()
  online = false
  act(edit)
  await act(() => save())
  studio.unmount()
  await settle()
  act(() => now().resetRoom())
}
const restore = async () => fireEvent.click(await screen.findByText('Tiklash'))

describe("a big picture on a wall and the floor of the server's copy", () => {
  it('an edit with no connection, restored: they stay on the server', async () => {
    await editedOffline()
    online = true
    renderStudio()
    await restore()
    expect(pictures(now().designState)).toEqual([paper, photo])
    expect(JSON.stringify({ ...localStorage })).not.toContain('A'.repeat(1000)) // moved in the storage, no bigger for it
    await act(() => save())
    expect(server).toMatchObject({ ceiling_h: 3.21 })
    expect(pictures(server.state.designState)).toEqual([paper, photo])
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it('taken off the wall with no connection, and nothing else changed: that is asked about, and done', async () => {
    await editedOffline()
    online = true
    const studio = renderStudio()
    await restore()
    await act(() => save()) // the server's copy is as this app writes it
    studio.unmount()
    act(() => now().resetRoom())
    await editedOffline(() => now().setWallCovering('A', { kind: 'plaster' }))
    online = true
    renderStudio()
    await restore()
    await act(() => save())
    expect(pictures(server.state.designState)).toEqual([{ kind: 'plaster' }, photo])
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it('restored with no connection: they come from the server before anything is saved over it', async () => {
    await editedOffline()
    const studio = renderStudio()
    await restore()
    act(() => now().setCeilingHeight(3300))
    await act(() => save())
    studio.unmount() // and the tab is closed once more, still offline
    await settle()
    act(() => now().resetRoom())

    renderStudio()
    await restore()
    await act(() => new Promise((r) => setTimeout(r, UNDO_COALESCE_MS + 50))) // a step of its own
    act(() => now().setCeilingHeight(3400))
    expect(useRoomStore.temporal.getState().pastStates).toHaveLength(1)
    online = true
    await act(() => save())
    expect(server).toMatchObject({ ceiling_h: 3.4 })
    expect(pictures(server.state.designState)).toEqual([paper, photo])
    expect(pictures(now().designState)).toEqual([paper, photo])
    expect(useRoomStore.temporal.getState().pastStates).toEqual([]) // no step back to the room without them

    // Once: a wall made bare by hand after that stays so.
    act(() => now().setWallCovering('A', { kind: 'plaster' }))
    await act(() => save())
    expect(pictures(server.state.designState)).toEqual([{ kind: 'plaster' }, photo])
  })

  it('restored with no connection, and another room opened while they were on their way: nothing is sent', async () => {
    await editedOffline()
    renderStudio()
    await restore()
    online = true
    updateRoom.mockClear()
    getRoom.mockImplementationOnce(async () => { now().resetRoom(); return structuredClone(server) })
    await act(() => save())
    expect(updateRoom).not.toHaveBeenCalled()
    expect(readRoomDraft('u1', 'A')).toMatchObject({ payload: { ceiling_h: 3.21 }, leftOut: { floor: expect.any(String) } })
  })

  it('restored with no connection, and the wall painted: the paint stays', async () => {
    await editedOffline()
    renderStudio()
    await restore()
    act(() => now().setWallCovering('A', { kind: 'paint', color: '#abcdef' }))
    online = true
    await act(() => save())
    expect(pictures(server.state.designState)).toEqual([{ kind: 'paint', color: '#abcdef' }, photo])
  })

  it('restored with no connection, and the room deleted elsewhere meanwhile: that is said', async () => {
    await editedOffline()
    renderStudio()
    await restore()
    online = true
    getRoom.mockRejectedValue(new ApiError('no room', 404))
    updateRoom.mockClear()
    updateRoom.mockRejectedValueOnce(new ApiError('no room', 404))
    await act(() => save())
    getRoom.mockImplementation(async () => structuredClone(server))
    expect(updateRoom).toHaveBeenCalledTimes(1)
  })
})
