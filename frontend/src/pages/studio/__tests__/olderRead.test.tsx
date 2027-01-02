/**
 * The studio reads its room again (the tab gets the focus back, or the room is opened again). Such a read, begun
 * before a save and answered after it, is older than what is on screen: it took the saved edit off the screen, the
 * next one got a false "changed on another device", and "my copy" then deleted the first on the server too
 * (studio-709-6, the check of PR #709).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { updateRoom } from '@/lib/api'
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

import SmetaPage from '@/pages/smeta/SmetaPage'
import StudioPage from '../StudioPage'

type Design = Record<string, unknown>
type ServerRoom = { id: string; updated_at: string; state: { designState?: Design } } & Record<string, unknown>
let rooms: Record<string, ServerRoom>
/** How long the answer to a read takes, after the server has read it; and how long a save takes to get there. */
let answered: number
let sent: number
let refused: number

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms) })
const later = (at: string) => new Date(Math.max(Date.now(), Date.parse(at) + 1)).toISOString()
const answer = async (url: string, { method = 'GET', body }: RequestInit = {}): Promise<Response> => {
  const id = /\/rooms\/([AB])$/.exec(new URL(url, 'http://x').pathname)?.[1]
  if (/estimate/.test(url)) return json(200, { lines: [], stores: [], total_uzs: 0, total_min: 0, total_max: 0, total_approx_uzs: 0, usd_rate: 12000, warnings: [] })
  if (!id) return json(200, [])
  if (method !== 'PATCH') { const read = rooms[id]; await wait(answered); return json(200, read) }
  await wait(sent)
  const { expected_updated_at: over, ...change } = JSON.parse(String(body)) as { expected_updated_at?: string }
  if (over && over !== rooms[id].updated_at) { refused++; return json(409, { detail: 'changed' }) }
  return json(200, rooms[id] = { ...rooms[id], ...change, updated_at: later(rooms[id].updated_at) })
}
const tick = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 100)) })
}
let router: ReturnType<typeof createMemoryRouter>
const go = async (to: string) => { await act(() => router.navigate(to)); await tick(200) }
const paint = (d: Design) => act(() => useRoomStore.getState().setDesignState(d as never))
const design = () => useRoomStore.getState().designState
const focus = () => act(() => { window.dispatchEvent(new Event('visibilitychange')) })

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  localStorage.clear()
  useRoomStore.getState().resetRoom()
  useAuthStore.setState({ user: { id: 'u1' } as AuthUser, isAuthenticated: true })
  const at = new Date(Date.now() - 86_400_000).toISOString()
  rooms = Object.fromEntries(['A', 'B'].map((id) => [id, { id, apartment_id: 'apt', name: `Xona ${id}`, room_type: 'oshxona', updated_at: at, state: {} }]))
  answered = 50
  sent = 50
  refused = 0
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => answer(String(url), init)))
  router = createMemoryRouter([
    { path: '/studio/:roomId', element: <StudioPage />, children: [{ index: true, element: <p>scene</p> }] },
    { path: '/smeta/:roomId', element: <SmetaPage /> },
    { path: '/projects', element: <p>loyihalar</p> },
  ], { initialEntries: ['/studio/A'] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 300_000 } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await tick(500)
  expect(useRoomStore.getState().roomId).toBe('A')
  await tick(310_000) // what was read is not fresh any more
})
afterEach(async () => { cleanup(); await tick(60_000); vi.unstubAllGlobals(); vi.useRealTimers() })

/** The edit saved is on screen, and the next one is saved after it without a question. */
const goesOn = async () => {
  expect(rooms.A.state.designState).toMatchObject({ waterInlet: true })
  expect(design()).toMatchObject({ waterInlet: true })
  paint({ waterHeater: true })
  await tick(5000)
  expect([refused, screen.queryByRole('dialog')]).toEqual([0, null])
  expect(rooms.A.state.designState).toMatchObject({ waterInlet: true, waterHeater: true })
}

it.each([2300, 3500, 4500])('the tab gets the focus back, and the read is answered after %i ms, later than the save made meanwhile', async (ms) => {
  answered = ms
  focus()
  await tick(100)
  answered = 50
  paint({ waterInlet: true })
  await tick(6000)
  await goesOn()
})

it('the room is opened again while the save sent on leaving is on its way', async () => {
  answered = 3500
  sent = 1000
  paint({ waterInlet: true })
  await tick(300)
  await go('/projects')
  await go('/studio/A')
  answered = 50
  await tick(6000)
  await goesOn()
})

it('another room is opened after such a read, and then this one: the edit is there', async () => {
  answered = 3500
  focus()
  await tick(100)
  answered = 50
  paint({ waterInlet: true })
  await tick(6000)
  await go('/studio/B')
  await tick(500)
  expect(useRoomStore.getState().roomId).toBe('B')
  await go('/studio/A')
  await tick(500)
  await goesOn()
})

// SE3 of the check of PR #715: the estimate's own read put the copy from before the save back in the cache.
describe('the estimate reads the room, and an edit is saved meanwhile', () => {
  const otherAndBack = async () => {
    await tick(6000)
    await go('/studio/B')
    await tick(500)
    expect(useRoomStore.getState().roomId).toBe('B')
    await go('/studio/A')
    await tick(500)
    await goesOn()
  }

  it('over the studio: another room is opened, and then this one: the edit is there', async () => {
    answered = 4000
    await go('/studio/A?smeta=1')
    answered = 50
    await go('/studio/A')
    paint({ waterInlet: true })
    await otherAndBack()
  })

  it('on its own page, the save sent on leaving the studio: the same', async () => {
    paint({ waterInlet: true })
    await tick(300)
    answered = 4000
    sent = 1000
    await go('/smeta/A')
    answered = 50
    await otherAndBack()
  })
})

it('the room was saved on another device before that read, and written by another page of this tab since: it is not taken back either', async () => {
  rooms.A = { ...rooms.A, state: { designState: { ventFan: true } }, updated_at: later(rooms.A.updated_at) }
  answered = 1500
  focus()
  await tick(1200)
  await act(async () => { await updateRoom('A', { state: { designState: { waterInlet: true } } }) })
  paint({ waterInlet: true })
  act(() => useRoomStore.getState().markSaved())
  await tick(600) // the read is answered, before the autosave
  expect(design()).toMatchObject({ waterInlet: true })
})

it('a copy saved on another device since is shown, as before', async () => {
  rooms.A = { ...rooms.A, state: { designState: { ventFan: true } }, updated_at: later(rooms.A.updated_at) }
  focus()
  await tick(500)
  expect(design()).toMatchObject({ ventFan: true })
})
