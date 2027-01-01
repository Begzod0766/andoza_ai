/**
 * The new-room wizard saves by itself. Its room opened from the projects before such a save was answered: the
 * answer marked the copy in the store as another one, and the studio on screen sent nothing for the whole visit,
 * without a word (the second check of PR #705, studio-705b-1).
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { useRoomStore } from '@/store/roomStore'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

import WizardPage from '@/pages/wizard/WizardPage'
import StudioPage from '../StudioPage'

type Body = { expected_updated_at?: string; geometry?: { walls: { id: string; length: number }[] }; state?: { designState?: object } }
type ServerRoom = Body & { updated_at: string }
let room: ServerRoom | null
/** How long the answer to a new room, and to a save, takes; the server has it at once. */
let back: { create: number; save: number }
let refused: number
const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms) })
const answer = async (url: string, { method = 'GET', body }: RequestInit = {}): Promise<Response> => {
  const path = new URL(url, 'http://x').pathname.replace(/^.*\/api\/v1/, '')
  const sent = JSON.parse(String(body ?? '{}')) as Body
  if (path.startsWith('/draft-rooms')) return json(method === 'DELETE' ? 204 : 200, { id: 'd1', state: {} })
  if (method === 'POST' && path === '/apartments/apt/rooms') {
    room = { id: 'A', apartment_id: 'apt', name: 'Xona', room_type: 'oshxona', state: {}, ...sent, updated_at: new Date().toISOString() } as ServerRoom
    const said = room
    await wait(back.create)
    return json(201, said)
  }
  if (path !== '/rooms/A') return json(200, [])
  if (!room) return json(404, {})
  if (method !== 'PATCH') return json(200, room)
  const { expected_updated_at: over, ...change } = sent
  if (over && over !== room.updated_at) { refused++; return json(409, { detail: 'changed' }) }
  room = { ...room, ...change, updated_at: new Date(Math.max(Date.parse(room.updated_at) + 1, Date.now())).toISOString() }
  const said = room
  await wait(back.save)
  return json(200, said)
}
const tick = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 100)) })
}
let router: ReturnType<typeof createMemoryRouter>
const go = async (to: string) => { await act(() => router.navigate(to)); await tick(100) }

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  room = null
  refused = 0
  back = { create: 50, save: 50 }
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => answer(String(url), init)))
  router = createMemoryRouter([
    { path: '/wizard', element: <WizardPage /> },
    { path: '/projects', element: <p>loyihalar</p> },
    { path: '/studio/:roomId', element: <StudioPage />, children: [{ index: true, element: <p>scene</p> }] },
  ], { initialEntries: ['/wizard?apartmentId=apt'] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await tick(1000)
  fireEvent.click(screen.getByText('Keyingi')) // the walls: the room is made 1.5 s later
})
afterEach(async () => { cleanup(); await tick(60_000); vi.unstubAllGlobals(); vi.useRealTimers() })

const openFromProjects = async () => {
  await go('/projects')
  await go('/studio/A')
  await screen.findByText('scene')
}
const edit = async () => {
  act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
  await tick(9000)
  expect(room!.state!.designState).toMatchObject({ waterInlet: true })
  expect(useRoomStore.getState().isDirty).toBe(false)
  expect(screen.queryByRole('dialog')).toBeNull()
}

/** Wall A is changed in the wizard, its save answered so much later, and the room opened before that. */
const openedDuringSave = async (answers: number) => {
  await tick(2000)
  back.save = answers
  act(() => useRoomStore.getState().setWallLength('A', 4200))
  await tick(1600)
  expect(room!.geometry!.walls[0].length).toBe(4.2)
  await openFromProjects()
  back.save = 50
}

it('a wall saved by the wizard, the answer on its way: the studio opened meanwhile saves its edits after it', async () => {
  await openedDuringSave(2000)
  await tick(3000)
  await edit()
  expect([refused, room!.geometry!.walls[0].length]).toEqual([0, 4.2])
})

it('an edit made before that answer: the version is not known yet, so the person is asked, and it is saved then', async () => {
  await openedDuringSave(5000)
  await tick(300)
  act(() => useRoomStore.getState().setDesignState({ waterInlet: true }))
  await tick(3000)
  expect(refused).toBe(1)
  await tick(3000)
  fireEvent.click(screen.getByText('Mening nusxamni saqlash (ustiga yozish)'))
  await tick(3000)
  await edit()
  expect(room!.geometry!.walls[0].length).toBe(4.2)
})

it('the same while the answer that the room was made is on its way', async () => {
  back.create = 3000
  await tick(1600)
  expect(room).not.toBeNull()
  await openFromProjects()
  await tick(3000)
  await edit()
})
