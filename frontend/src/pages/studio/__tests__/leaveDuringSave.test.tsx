/**
 * An edit made while the save before it is still out, and the studio left at once (the recheck of PR #703,
 * session-room-second-edit). It was never sent: it stayed on the device only, and a sign-out removed it
 * from there without a word. The first save's answer sends it now, and a sign-out waits for both.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AUTOSAVE_DELAY_MS } from '@/lib/autosave'
import { readRoomDraft } from '@/lib/roomDraft'
import { useSignOut } from '@/lib/useSignOut'
import { useAuthStore, type AuthUser } from '@/store/authStore'
import { useRoomStore } from '@/store/roomStore'
import type { DesignState } from '@/store/types'

vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }), showToast: vi.fn() }))
vi.mock('@/components/studio/StudioMenu', async () => {
  const React = await import('react')
  return { StudioMenu: React.forwardRef(({ children }: { children: React.ReactNode }, _ref) => <div>{children}</div>) }
})
vi.mock('@/components/studio/RoomSettingsSheet', () => ({ default: () => null }))
vi.mock('@/hooks/useRestoreUserModels', () => ({ useRestoreUserModels: () => {} }))

import StudioPage from '../StudioPage'

type Design = Partial<Pick<DesignState, 'waterInlet' | 'ventFan' | 'waterHeater'>>
type ServerRoom = { id: string; updated_at: string; state: { name: string; designState?: Design } } & Record<string, unknown>
let room: ServerRoom
/** Every PATCH the server took or refused. */
let patches: { status: number; design: Design }[]
/** How long each save takes, in order; the last one repeats. */
let takes: number[]
let clock: number
const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const answer = async (url: string, init: RequestInit = {}): Promise<Response> => {
  const path = new URL(url, 'http://x').pathname.replace(/^.*\/api\/v1/, '')
  if (path === '/auth/logout') return json(204, null)
  if (path !== '/rooms/A') return json(200, [])
  if (init.method !== 'PATCH') return json(200, room)
  const body = JSON.parse(String(init.body)) as { expected_updated_at: string; state: ServerRoom['state'] }
  await new Promise((r) => { setTimeout(r, takes.length > 1 ? takes.shift() : takes[0]) })
  const status = body.expected_updated_at === room.updated_at ? 200 : 409
  patches.push({ status, design: body.state.designState ?? {} })
  if (status === 409) return json(409, { detail: 'changed' })
  room = { ...room, state: body.state, updated_at: new Date((clock += 1000)).toISOString() }
  return json(200, room)
}

const Home = () => {
  const { signOut } = useSignOut()
  return <button onClick={() => void signOut()}>Chiqish</button>
}
let router: ReturnType<typeof createMemoryRouter>
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const paint = (design: Design) => act(() => useRoomStore.getState().setDesignState(design))
const signedOut = () => useAuthStore.getState().user === null

/** Two edits, the second one during the save of the first, and out of the studio. */
const leaveDuringSave = async () => {
  paint({ waterInlet: true })
  await tick(AUTOSAVE_DELAY_MS + 100)
  paint({ ventFan: false })
  await tick(100)
  expect(patches).toEqual([])
  await act(() => router.navigate('/projects'))
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  clock = Date.parse('2027-01-01T09:00:00Z')
  room = {
    id: 'A', apartment_id: 'apt', name: 'Oshxona', room_type: 'oshxona', updated_at: new Date(clock).toISOString(),
    state: { name: 'Oshxona' }, length: 3.5, width: 3, ceiling_height: 2.7, area: 10.5,
  }
  patches = []
  takes = [1600]
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => answer(String(url), init)))
  router = createMemoryRouter([
    { path: '/studio/:roomId', element: <StudioPage />, children: [{ index: true, element: <p>scene</p> }] },
    { path: '/projects', element: <Home /> },
    { path: '/login', element: <p>kirish</p> },
  ], { initialEntries: ['/studio/A'] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await vi.waitFor(() => expect(useRoomStore.getState().roomId).toBe('A'))
  await screen.findByText('scene')
})
afterEach(async () => { await tick(20_000); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('the studio is left while a save is out, with another edit behind it', () => {
  it('that edit is sent right after it, over the version it made', async () => {
    await leaveDuringSave()
    await tick(3400)
    expect(patches).toMatchObject([
      { status: 200, design: { waterInlet: true } },
      { status: 200, design: { waterInlet: true, ventFan: false } },
    ])
    expect(readRoomDraft('u1', 'A')).toBeNull()
    expect(useRoomStore.getState().isDirty).toBe(false)
  })

  it('a sign-out waits for both, and takes nothing with it', async () => {
    await leaveDuringSave()
    fireEvent.click(screen.getByText('Chiqish'))
    await tick(2000)
    expect(signedOut()).toBe(false)
    await tick(2000)
    expect(signedOut()).toBe(true)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
  })

  it('the first one fails: the edit is sent all the same', async () => {
    const real = vi.mocked(fetch).getMockImplementation()!
    let first = true
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method !== 'PATCH' || !first) return real(url, init)
      first = false
      await new Promise((r) => { setTimeout(r, 1600) })
      throw new TypeError('Failed to fetch')
    })
    await leaveDuringSave()
    await tick(3400)
    expect(room.state.designState).toMatchObject({ waterInlet: true, ventFan: false })
  })

  it('the first one is refused, the room was changed elsewhere: nothing is sent over that', async () => {
    await leaveDuringSave()
    room = { ...room, state: { name: 'Boshqa qurilmadan' }, updated_at: new Date((clock += 1000)).toISOString() }
    await tick(60_000)
    expect(patches).toMatchObject([{ status: 409 }])
    expect(room.state.name).toBe('Boshqa qurilmadan')
    expect(readRoomDraft('u1', 'A')).toMatchObject({ conflict: true, payload: { state: { designState: { ventFan: false } } } })
  })

  it('another room was opened meanwhile: its edits are not sent as this one\'s, the draft keeps them', async () => {
    await leaveDuringSave()
    act(() => useRoomStore.setState({ roomId: 'B' }))
    await tick(60_000)
    expect(patches).toHaveLength(1)
    expect(readRoomDraft('u1', 'A')).toMatchObject({ payload: { state: { designState: { ventFan: false } } } })
  })

  it.each([
    ['during the first save', 200],
    ['during the second one', 1700],
  ])('opened again and edited %s: every edit is saved, and nothing is asked', async (_, after) => {
    takes = [1600, 4000, 100]
    await leaveDuringSave()
    await act(() => router.navigate('/studio/A'))
    await tick(after)
    paint({ waterHeater: true })
    await tick(30_000)
    const all = { waterInlet: true, ventFan: false, waterHeater: true }
    expect(room.state.designState).toMatchObject(all)
    expect(useRoomStore.getState()).toMatchObject({ isDirty: false, designState: all })
    expect(patches.map((p) => p.status)).not.toContain(409)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(readRoomDraft('u1', 'A')).toBeNull()
  })

  it('with nothing behind it, nothing more is sent', async () => {
    paint({ waterInlet: true })
    await tick(AUTOSAVE_DELAY_MS + 100)
    await act(() => router.navigate('/projects'))
    await tick(60_000)
    expect(patches).toHaveLength(1)
  })
})
